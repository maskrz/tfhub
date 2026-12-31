import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { keepScreenOn } from './keep-screen-on';

const needed = signal(false);

@Component({ template: '' })
class Host {
  constructor() {
    keepScreenOn(needed);
  }
}

describe('keepScreenOn', () => {
  const release = vi.fn(async () => undefined);
  const request = vi.fn(async () => ({ release }));

  beforeEach(() => {
    vi.clearAllMocks();
    needed.set(false);
    Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request } });
  });
  afterEach(() => Reflect.deleteProperty(navigator, 'wakeLock'));

  it('holds the lock only while it is needed and asks again after returning to the page', async () => {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    expect(request).not.toHaveBeenCalled();
    needed.set(true);
    TestBed.tick();
    await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(1));
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.waitFor(() => expect(release).toHaveBeenCalledTimes(1));
    expect(request).toHaveBeenCalledTimes(2);
    needed.set(false);
    TestBed.tick();
    expect(release).toHaveBeenCalledTimes(2);
  });

  it('releases the lock when the page closes and ignores a refusal', async () => {
    request.mockRejectedValueOnce(new Error('low battery'));
    const fixture = TestBed.createComponent(Host);
    needed.set(true);
    TestBed.tick();
    await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(1));
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(2));
    await Promise.resolve();
    fixture.destroy();
    await vi.waitFor(() => expect(release).toHaveBeenCalledTimes(1));
    document.dispatchEvent(new Event('visibilitychange'));
    expect(request).toHaveBeenCalledTimes(2);
  });
});
