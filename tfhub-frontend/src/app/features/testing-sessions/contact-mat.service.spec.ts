import { TestBed } from '@angular/core/testing';
import { ContactMatService, parseMatStatus } from './contact-mat.service';

const id = 'fedcba9876543210';
const raw =
  '{"v":1,"type":"result","id":"fedcba9876543210","test":"CMJ","status":"VALID","simulated":false,"jump_height_m":0.123456789}';

class FakeCharacteristic extends EventTarget {
  value?: DataView;
  writes: string[] = [];
  pending = true;
  pendingId = id;
  state = 0;
  persisted = false;
  ackFailure: 'before' | 'after' | null = null;
  startError = false;
  autoConfirmStart = true;
  dropFirstChunk = false;
  result = raw;
  private dropped = false;

  async readValue(): Promise<DataView> {
    return new DataView(new ArrayBuffer(0));
  }
  async startNotifications(): Promise<FakeCharacteristic> {
    return this;
  }
  emitError(code: number): void {
    this.emit(new Uint8Array([1, 69, code]));
  }
  async writeValueWithResponse(bytes: Uint8Array): Promise<void> {
    const command = new TextDecoder().decode(bytes);
    this.writes.push(command);
    if (command === 'STATUS') this.emitStatus();
    if (command.startsWith('START ')) {
      if (this.startError) this.emitError(1);
      else if (this.autoConfirmStart) {
        this.state = command.includes('POGO') ? 6 : command.includes('DJ') ? 3 : 1;
        this.emitStatus();
      }
    }
    if (command.startsWith('GET ')) {
      if (this.dropFirstChunk && !this.dropped) {
        this.dropped = true;
        return;
      }
      const offset = Number(command.slice(4));
      const chunk = new TextEncoder().encode(this.result).slice(offset, offset + 15);
      const packet = new Uint8Array(5 + chunk.length);
      packet.set([1, 68, offset & 255, offset >> 8, chunk.length]);
      packet.set(chunk, 5);
      this.emit(packet);
    }
    if (command.startsWith('ACK ')) {
      if (!this.persisted) throw new Error('ACK before persistence');
      if (this.ackFailure === 'before') throw new Error('disconnected before ACK');
      this.pending = false;
      if (this.ackFailure === 'after') throw new Error('confirmation lost');
    }
  }
  private emitStatus(): void {
    const packet = new Uint8Array(20);
    packet.set([1, 83, this.state]);
    if (this.pending) {
      for (let i = 0; i < 8; i++)
        packet[9 + i] = parseInt(this.pendingId.slice(14 - 2 * i, 16 - 2 * i), 16);
    }
    this.emit(packet);
  }
  confirmStart(state: number): void {
    this.state = state;
    this.emitStatus();
  }
  private emit(packet: Uint8Array): void {
    this.value = new DataView(packet.buffer);
    this.dispatchEvent(new Event('characteristicvaluechanged'));
  }
}

describe('ContactMatService', () => {
  let service: ContactMatService;
  let characteristic: FakeCharacteristic;
  let device: EventTarget & { id: string; gatt: object };

  beforeEach(() => {
    characteristic = new FakeCharacteristic();
    const server = {
      connected: true,
      connect: async () => server,
      disconnect: () => device.dispatchEvent(new Event('gattserverdisconnected')),
      getPrimaryService: async () => ({ getCharacteristic: async () => characteristic }),
    };
    device = Object.assign(new EventTarget(), { id: 'mat', gatt: server });
    Object.defineProperty(window, 'isSecureContext', { configurable: true, value: true });
    Object.defineProperty(navigator, 'bluetooth', {
      configurable: true,
      value: { requestDevice: async () => device },
    });
    TestBed.configureTestingModule({});
    service = TestBed.inject(ContactMatService);
  });

  afterEach(() => vi.restoreAllMocks());

  it('parses the complete 64-bit identifier without numerical conversion', () => {
    const bytes = new Uint8Array(20);
    bytes.set([1, 83]);
    bytes.set([0x10, 0x32, 0x54, 0x76, 0x98, 0xba, 0xdc, 0xfe], 9);
    expect(parseMatStatus(new DataView(bytes.buffer)).pendingId).toBe(id);
    expect(() => parseMatStatus(new DataView(new ArrayBuffer(3)))).toThrow();
  });

  it('reassembles chunks, persists exact JSON and only then acknowledges', async () => {
    await service.connect();
    let captured = '';
    await service.retrieveAndPersist(id, async (value) => {
      captured = value;
      expect(characteristic.writes.some((write) => write.startsWith('ACK '))).toBe(false);
      characteristic.persisted = true;
    });
    expect(captured).toBe(raw);
    expect(characteristic.writes).toContain(`ACK ${id}`);
    expect(service.status()?.pendingId).toBeNull();
    expect(
      characteristic.writes.filter((write) => write.startsWith('GET ')).length,
    ).toBeGreaterThan(1);
  });

  it('does not acknowledge failed persistence and recovers after reconnect', async () => {
    const log = vi.spyOn(console, 'info').mockImplementation(() => {});
    await service.connect();
    await expect(
      service.retrieveAndPersist(id, async () => {
        throw new Error('backend unavailable');
      }),
    ).rejects.toThrow('backend unavailable');
    expect(log).toHaveBeenCalledWith('Contact mat result received', raw);
    expect(characteristic.writes.some((write) => write.startsWith('ACK '))).toBe(false);
    service.disconnect();
    await service.connect();
    expect(service.status()?.pendingId).toBe(id);
    await service.retrieveAndPersist(id, async () => {
      characteristic.persisted = true;
    });
    expect(characteristic.writes).toContain(`ACK ${id}`);
  });

  it('logs complete invalid results before saving them', async () => {
    const log = vi.spyOn(console, 'info').mockImplementation(() => {});
    characteristic.result = raw.replace('"VALID"', '"INVALID"');
    await service.connect();
    await service.retrieveAndPersist(id, async (value) => {
      expect(log).toHaveBeenCalledWith('Contact mat result received', value);
      characteristic.persisted = true;
    });
  });

  it('logs a complete malformed result before rejecting it without ACK', async () => {
    const log = vi.spyOn(console, 'info').mockImplementation(() => {});
    characteristic.result = '{invalid JSON}';
    await service.connect();
    const persist = vi.fn();
    await expect(service.retrieveAndPersist(id, persist)).rejects.toThrow();
    expect(log).toHaveBeenCalledWith('Contact mat result received', characteristic.result);
    expect(persist).not.toHaveBeenCalled();
    expect(characteristic.writes.some((write) => write.startsWith('ACK '))).toBe(false);
  });

  it('retries a missing result chunk', async () => {
    characteristic.dropFirstChunk = true;
    await service.connect();
    await service.retrieveAndPersist(id, async () => {
      characteristic.persisted = true;
    });
    expect(characteristic.writes.filter((write) => write === 'GET 0')).toHaveLength(2);
  });

  it('uses the fixed Pogo command and exposes device errors', async () => {
    characteristic.pending = false;
    await service.connect();
    await service.start('POGO');
    expect(characteristic.writes).toContain('START POGO 10');
    characteristic.emitError(2);
    expect(service.error()).toContain('2');
  });

  it.each([
    ['CMJ', 'START CMJ'],
    ['DJ', 'START DJ'],
    ['POGO', 'START POGO 10'],
  ] as const)('sends and confirms the existing command for %s', async (protocol, command) => {
    characteristic.pending = false;
    await service.connect();
    await service.start(protocol);
    expect(characteristic.writes).toContain(command);
    expect(service.status()?.state).not.toBe(0);
  });

  it('rejects START when the firmware reports an error', async () => {
    characteristic.pending = false;
    characteristic.startError = true;
    await service.connect();
    await expect(service.start('CMJ')).rejects.toThrow('Błąd maty');
    expect(characteristic.state).toBe(0);
  });

  it('does not confirm readiness from a successful write alone', async () => {
    characteristic.pending = false;
    characteristic.autoConfirmStart = false;
    await service.connect();
    let confirmed = false;
    const start = service.start('CMJ').then(() => {
      confirmed = true;
    });
    await vi.waitFor(() => expect(characteristic.writes).toContain('START CMJ'));
    expect(confirmed).toBe(false);
    characteristic.confirmStart(1);
    await start;
    expect(confirmed).toBe(true);
  });

  it('reports an unexpected disconnect and clears connection status', async () => {
    await service.connect();
    device.dispatchEvent(new Event('gattserverdisconnected'));
    expect(service.connected()).toBe(false);
    expect(service.error()).toContain('rozłączona');
  });

  it('connects the same mat again without the browser list', async () => {
    const request = vi.spyOn(
      (navigator as unknown as { bluetooth: { requestDevice: () => Promise<unknown> } }).bluetooth,
      'requestDevice',
    );
    await service.connect();
    expect(service.known()).toBe(true);
    device.dispatchEvent(new Event('gattserverdisconnected'));
    await service.reconnect();
    expect(service.connected()).toBe(true);
    expect(service.error()).toBeNull();
    expect(request).toHaveBeenCalledTimes(1);
    device.dispatchEvent(new Event('gattserverdisconnected'));
    expect(service.connected()).toBe(false);
  });

  it('retries ACK for a saved pending result and tolerates a subsequent retry', async () => {
    characteristic.persisted = true;
    await service.connect();
    await service.reconcileSavedResult(id);
    await service.reconcileSavedResult(id);
    expect(characteristic.writes.filter((write) => write === `ACK ${id}`)).toHaveLength(1);
  });

  it('reconciles an already cleared result without sending another ACK', async () => {
    characteristic.pending = false;
    await service.connect();
    await service.reconcileSavedResult(id);
    expect(characteristic.writes.some((write) => write.startsWith('ACK '))).toBe(false);
  });

  it('does not acknowledge another result or start while a result is pending', async () => {
    characteristic.pendingId = '1111111111111111';
    await service.connect();
    await expect(service.reconcileSavedResult(id)).rejects.toThrow('inny wynik');
    await expect(service.start('CMJ')).rejects.toThrow();
    expect(
      characteristic.writes.some((write) => write.startsWith('ACK ') || write.startsWith('START ')),
    ).toBe(false);
  });

  it('does not reconcile while the device is measuring', async () => {
    characteristic.pending = false;
    characteristic.state = 1;
    await service.connect();
    await expect(service.reconcileSavedResult(id)).rejects.toThrow('wykonuje pomiar');
    await expect(service.start('CMJ')).rejects.toThrow();
  });

  it.each(['before', 'after'] as const)(
    'recovers when the connection fails %s ACK processing',
    async (failure) => {
      characteristic.ackFailure = failure;
      await service.connect();
      let saved = '';
      await expect(
        service.retrieveAndPersist(id, async (value) => {
          saved = value;
          characteristic.persisted = true;
        }),
      ).rejects.toThrow();
      expect(saved).toBe(raw);
      service.disconnect();
      characteristic.ackFailure = null;
      await service.connect();
      await service.reconcileSavedResult(id);
      expect(characteristic.pending).toBe(false);
      expect(saved).toBe(raw);
    },
  );
});
