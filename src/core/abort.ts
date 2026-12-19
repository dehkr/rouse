import type { VoidFn } from '../types';

/**
 * Runs `onAbort` once when `signal` aborts. Returns a closer that detaches from `signal`,
 * then runs `onClose`, so an early close leaves nothing attached to a long-lived signal.
 * Without a signal, returns `onClose`. Callers check `signal.aborted` before attaching.
 */
export function bindToSignal(
  signal: AbortSignal | null | undefined,
  onAbort: VoidFn,
  onClose: VoidFn = onAbort,
): VoidFn {
  if (!signal) {
    return onClose;
  }

  signal.addEventListener('abort', onAbort, { once: true });

  return () => {
    signal.removeEventListener('abort', onAbort);
    onClose();
  };
}
