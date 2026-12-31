import { Injectable, signal } from '@angular/core';
import { TestingProtocol } from './testing-session.model';

const SERVICE = '9e94e000-24b3-4f70-a649-376c3472feab';
const COMMAND = '9e94e001-24b3-4f70-a649-376c3472feab';
const EVENT = '9e94e002-24b3-4f70-a649-376c3472feab';
const INFO = '9e94e003-24b3-4f70-a649-376c3472feab';

interface Characteristic extends EventTarget {
  value?: DataView;
  readValue(): Promise<DataView>;
  startNotifications(): Promise<Characteristic>;
  writeValueWithResponse(value: Uint8Array): Promise<void>;
}
interface GattService {
  getCharacteristic(uuid: string): Promise<Characteristic>;
}
interface GattServer {
  connected: boolean;
  connect(): Promise<GattServer>;
  disconnect(): void;
  getPrimaryService(uuid: string): Promise<GattService>;
}
interface MatDevice extends EventTarget {
  id: string;
  name?: string;
  gatt?: GattServer;
}
interface BluetoothApi {
  requestDevice(options: { filters: { services: string[] }[] }): Promise<MatDevice>;
}
interface MatNavigator extends Navigator {
  bluetooth?: BluetoothApi;
}
interface ChunkWaiter {
  offset: number;
  resolve: (value: Uint8Array) => void;
  reject: (error: Error) => void;
}
interface StartWaiter {
  protocol: TestingProtocol;
  resolve: () => void;
  reject: (error: Error) => void;
}

export interface MatStatus {
  state: number;
  pendingId: string | null;
  simulated: boolean;
  completed: number;
  requested: number;
}

export function parseMatStatus(value: DataView): MatStatus {
  if (value.byteLength !== 20 || value.getUint8(0) !== 1 || value.getUint8(1) !== 83) {
    throw new Error('Nieprawidłowy pakiet stanu maty.');
  }
  let id = '';
  for (let i = 16; i >= 9; i--) id += value.getUint8(i).toString(16).padStart(2, '0');
  return {
    state: value.getUint8(2),
    pendingId: id === '0000000000000000' ? null : id,
    simulated: value.getUint8(17) === 1,
    completed: value.getUint16(5, true),
    requested: value.getUint16(7, true),
  };
}

@Injectable({ providedIn: 'root' })
export class ContactMatService {
  readonly connected = signal(false);
  readonly status = signal<MatStatus | null>(null);
  readonly error = signal<string | null>(null);
  readonly busy = signal(false);
  private device: MatDevice | null = null;
  private command: Characteristic | null = null;
  private events: Characteristic | null = null;
  private readonly onNotification = (event: Event): void => {
    const characteristic = event.target as Characteristic;
    if (characteristic.value) this.notification(characteristic.value);
  };
  private waiter: ChunkWaiter | null = null;
  private generation = 0;
  private writeChain: Promise<void> = Promise.resolve();
  private statusWaiter: ((status: MatStatus) => void) | null = null;
  private startWaiter: StartWaiter | null = null;
  /** A stable listener, so connecting the same mat again does not add another one. */
  private readonly onDeviceDisconnected = (event: Event): void => {
    if (event.target === this.device && this.connected()) {
      this.disconnected();
      this.error.set('Mata została rozłączona. Połącz ją ponownie.');
    }
  };
  /** Whether a mat was already chosen in this tab and can be connected without the browser's list. */
  readonly known = signal(false);
  get deviceId(): string | null {
    return this.device?.id ?? null;
  }
  get supported(): boolean {
    return window.isSecureContext && !!(navigator as MatNavigator).bluetooth;
  }

  async connect(): Promise<void> {
    if (!this.supported)
      throw new Error(
        'Web Bluetooth wymaga obsługiwanej przeglądarki i bezpiecznego połączenia HTTPS.',
      );
    const bluetooth = (navigator as MatNavigator).bluetooth;
    if (!bluetooth) throw new Error('Web Bluetooth jest niedostępny.');
    const device = await bluetooth.requestDevice({ filters: [{ services: [SERVICE] }] });
    if (!device.gatt) throw new Error('Urządzenie nie udostępnia GATT.');
    this.device = device;
    device.addEventListener('gattserverdisconnected', this.onDeviceDisconnected);
    await this.open(device.gatt);
  }

  /** Connects the mat chosen before. The mat keeps measuring and keeps its result while disconnected. */
  async reconnect(): Promise<void> {
    const gatt = this.device?.gatt;
    if (!gatt) return this.connect();
    try {
      await this.open(gatt);
    } catch {
      throw new Error(
        'Nie udało się połączyć z tą samą matą. Sprawdź, czy jest włączona i w pobliżu, albo wybierz ją z listy.',
      );
    }
  }

  private async open(gatt: GattServer): Promise<void> {
    this.error.set(null);
    try {
      const server = await gatt.connect();
      const service = await server.getPrimaryService(SERVICE);
      await (await service.getCharacteristic(INFO)).readValue();
      const events = await service.getCharacteristic(EVENT);
      this.events = events;
      events.addEventListener('characteristicvaluechanged', this.onNotification);
      await events.startNotifications();
      this.command = await service.getCharacteristic(COMMAND);
      this.connected.set(true);
      await this.refreshStatus();
      this.known.set(true);
    } catch (error) {
      this.disconnected();
      gatt.disconnect();
      throw error;
    }
  }

  disconnect(): void {
    const gatt = this.device?.gatt;
    this.disconnected();
    gatt?.disconnect();
    this.error.set(null);
  }
  private disconnected(): void {
    this.generation++;
    this.command = null;
    this.events?.removeEventListener('characteristicvaluechanged', this.onNotification);
    this.events = null;
    this.connected.set(false);
    this.status.set(null);
    this.waiter?.reject(new Error('Połączenie z matą zostało przerwane.'));
    this.waiter = null;
    this.startWaiter?.reject(new Error('Połączenie z matą zostało przerwane.'));
    this.startWaiter = null;
  }
  private notification(value: DataView): void {
    try {
      if (value.byteLength < 2 || value.getUint8(0) !== 1)
        throw new Error('Nieprawidłowy pakiet maty.');
      const kind = value.getUint8(1);
      if (kind === 83) {
        const status = parseMatStatus(value);
        this.status.set(status);
        const waiter = this.startWaiter;
        if (
          waiter &&
          (status.pendingId || this.isMeasurementState(waiter.protocol, status.state))
        ) {
          this.startWaiter = null;
          waiter.resolve();
        }
        this.statusWaiter?.(status);
        this.statusWaiter = null;
      } else if (kind === 68 && value.byteLength >= 5) {
        const offset = value.getUint16(2, true),
          length = value.getUint8(4);
        if (length > 15 || value.byteLength !== length + 5)
          throw new Error('Nieprawidłowy fragment wyniku.');
        if (this.waiter?.offset === offset) {
          const waiter = this.waiter;
          this.waiter = null;
          waiter.resolve(new Uint8Array(value.buffer, value.byteOffset + 5, length).slice());
        }
      } else if (kind === 69 && value.byteLength === 3) {
        const message = `Błąd maty (kod ${value.getUint8(2)}). Sprawdź matę i spróbuj ponownie.`;
        this.error.set(message);
        this.startWaiter?.reject(new Error(message));
        this.startWaiter = null;
      } else throw new Error('Nieznany pakiet maty.');
    } catch (error) {
      this.error.set(error instanceof Error ? error.message : 'Błąd pakietu maty.');
    }
  }
  private send(text: string): Promise<void> {
    const command = this.command;
    if (!command) return Promise.reject(new Error('Mata nie jest połączona.'));
    const work = this.writeChain.then(async () => {
      if (this.command !== command) throw new Error('Połączenie z matą zmieniło się.');
      await command.writeValueWithResponse(new TextEncoder().encode(text));
    });
    this.writeChain = work.catch(() => {});
    return work;
  }
  async refreshStatus(): Promise<MatStatus> {
    if (this.statusWaiter) throw new Error('Oczekiwanie na stan maty już trwa.');
    let timer: ReturnType<typeof setTimeout>;
    const response = new Promise<MatStatus>((resolve, reject) => {
      this.statusWaiter = resolve;
      timer = setTimeout(() => {
        this.statusWaiter = null;
        reject(new Error('Brak odpowiedzi maty na STATUS.'));
      }, 3000);
    });
    response.catch(() => {});
    try {
      await this.send('STATUS');
      return await response;
    } finally {
      clearTimeout(timer!);
      this.statusWaiter = null;
    }
  }
  async start(protocol: TestingProtocol): Promise<void> {
    const status = await this.refreshStatus();
    if (status.state !== 0 || status.pendingId)
      throw new Error('Mata nie jest gotowa lub ma oczekujący wynik.');
    this.error.set(null);
    let timer: ReturnType<typeof setTimeout>;
    const confirmation = new Promise<void>((resolve, reject) => {
      this.startWaiter = { protocol, resolve, reject };
      timer = setTimeout(
        () =>
          reject(
            new Error('Mata nie potwierdziła gotowości. Sprawdź połączenie i spróbuj ponownie.'),
          ),
        3000,
      );
    });
    confirmation.catch(() => {});
    try {
      await this.send(protocol === 'POGO' ? 'START POGO 10' : `START ${protocol}`);
      await confirmation;
    } finally {
      clearTimeout(timer!);
      this.startWaiter = null;
    }
  }
  private isMeasurementState(protocol: TestingProtocol, state: number): boolean {
    return protocol === 'CMJ'
      ? state >= 1 && state <= 2
      : protocol === 'DJ'
        ? state >= 3 && state <= 5
        : state >= 6 && state <= 8;
  }
  /** Stops the measurement; the mat then holds a CANCELLED result, which is saved like any other. */
  async cancel(): Promise<void> {
    await this.send('CANCEL');
  }
  async stop(): Promise<void> {
    await this.send('STOP');
  }
  async reconcileSavedResult(id: string): Promise<void> {
    if (!/^[0-9a-f]{16}$/.test(id)) throw new Error('Nieprawidłowy identyfikator wyniku.');
    const status = await this.refreshStatus();
    if (status.state !== 0) throw new Error('Mata nadal wykonuje pomiar. Sprawdź jej stan.');
    if (status.pendingId && status.pendingId !== id) {
      throw new Error('Mata przechowuje inny wynik. Nie można potwierdzić tej próby.');
    }
    if (!status.pendingId) return;
    await this.send(`ACK ${id}`);
    const after = await this.refreshStatus();
    if (after.state !== 0 || after.pendingId)
      throw new Error('Mata nie potwierdziła ACK. Sprawdź stan ponownie.');
  }
  private async chunk(offset: number, generation: number): Promise<Uint8Array> {
    for (let attempt = 0; attempt < 4; attempt++) {
      if (generation !== this.generation) throw new Error('Połączenie zmieniło się.');
      let timer: ReturnType<typeof setTimeout>;
      const reply = new Promise<Uint8Array>((resolve, reject) => {
        this.waiter = { offset, resolve, reject };
        timer = setTimeout(() => {
          this.waiter = null;
          reject(new Error('Przekroczono czas odbioru fragmentu.'));
        }, 1500);
      });
      reply.catch(() => {});
      try {
        await this.send(`GET ${offset}`);
        return await reply;
      } catch (error) {
        if (attempt === 3 || generation !== this.generation) throw error;
      } finally {
        clearTimeout(timer!);
        this.waiter = null;
      }
    }
    throw new Error('Nie udało się pobrać wyniku.');
  }
  async retrieveAndPersist(id: string, persist: (raw: string) => Promise<void>): Promise<void> {
    if (!/^[0-9a-f]{16}$/.test(id)) throw new Error('Nieprawidłowy identyfikator wyniku.');
    const status = await this.refreshStatus();
    if (status.pendingId !== id) throw new Error('Identyfikator wyniku na macie zmienił się.');
    if (this.busy()) throw new Error('Pobieranie już trwa.');
    this.busy.set(true);
    const generation = this.generation;
    try {
      const bytes: number[] = [];
      for (;;) {
        const part = await this.chunk(bytes.length, generation);
        bytes.push(...part);
        if (bytes.length > 16384) throw new Error('Wynik przekracza dozwolony rozmiar.');
        if (part.length < 15) break;
      }
      const raw = new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(bytes));
      console.info('Contact mat result received', raw);
      const payload: unknown = JSON.parse(raw);
      if (
        typeof payload !== 'object' ||
        payload === null ||
        !('v' in payload) ||
        payload.v !== 1 ||
        !('type' in payload) ||
        payload.type !== 'result' ||
        !('id' in payload) ||
        payload.id !== id
      )
        throw new Error('Niezgodny identyfikator wyniku.');
      await persist(raw);
      if (generation !== this.generation)
        throw new Error('Wynik zapisano, ale połączenie zostało przerwane przed ACK.');
      const current = await this.refreshStatus();
      if (current.pendingId !== id) throw new Error('Stan wyniku zmienił się przed ACK.');
      await this.send(`ACK ${id}`);
      const after = await this.refreshStatus();
      if (after.pendingId) throw new Error('Mata nie potwierdziła ACK. Sprawdź stan ponownie.');
    } finally {
      this.busy.set(false);
    }
  }
}
