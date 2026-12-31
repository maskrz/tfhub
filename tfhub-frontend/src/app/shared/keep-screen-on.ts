import { DestroyRef, effect, inject } from '@angular/core';

interface WakeLock {
  release(): Promise<void>;
}
interface WakeLockNavigator {
  wakeLock?: { request(type: 'screen'): Promise<WakeLock> };
}

/**
 * Keeps the phone's screen on while `needed` is true. The browser drops the lock when the page is hidden,
 * so it is requested again on return. Browsers without this feature behave as before.
 */
export function keepScreenOn(needed: () => boolean): void {
  let lock: WakeLock | null = null;
  let wanted = false;
  const release = () => {
    lock?.release().catch(() => undefined);
    lock = null;
  };
  const request = async () => {
    const wakeLock = (navigator as unknown as WakeLockNavigator).wakeLock;
    if (!wakeLock || document.visibilityState !== 'visible') return;
    try {
      const granted = await wakeLock.request('screen');
      release();
      lock = granted;
      if (!wanted) release();
    } catch {
      // Refused, for example with a low battery. The page works without it.
    }
  };
  const onVisible = () => {
    if (wanted) void request();
  };
  effect(() => {
    const next = needed();
    if (next === wanted) return;
    wanted = next;
    if (wanted) void request();
    else release();
  });
  document.addEventListener('visibilitychange', onVisible);
  inject(DestroyRef).onDestroy(() => {
    wanted = false;
    document.removeEventListener('visibilitychange', onVisible);
    release();
  });
}
