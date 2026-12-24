/*
 * Catch a throw inside the `computed` and rethrow it from the read. alien-signals doesn't
 * cache a throw, so a plain `computed` throws once and then returns its old value. It also
 * evaluates a `computed` in an effect's dirty check, before it re-arms the effect, so a
 * throw escaping there stops the effect for good. A fresh `ComputeError` always compares
 * changed, and the deps read before the throw stay tracked, so the next write recovers.
 */

import { computed as rawComputed } from 'alien-signals';

/** Carries a throw out of the `computed`, to rethrow from the read. */
class ComputeError {
  readonly error: unknown;
  constructor(error: unknown) {
    this.error = error;
  }
}

/**
 * Derives a value from other reactive state and caches it. Call the returned function to
 * read it. `fn` runs again only on a read after something it read has changed.
 *
 * If `fn` throws, every read throws the same error until something `fn` read changes.
 *
 * @param fn - A pure function that returns the value.
 *
 * @example
 * const total = computed(() => order.quantity * shop.price);
 * total();
 */
export function computed<T>(fn: () => T): () => T {
  // alien-signals passes the previous value to a computed getter. A bare signal
  // as `fn` would write it back, so call `fn` with no arguments.
  const value = rawComputed<T | ComputeError>(() => {
    try {
      return fn();
    } catch (error) {
      return new ComputeError(error);
    }
  });
  return () => {
    const result = value();
    if (result instanceof ComputeError) {
      throw result.error;
    }
    return result;
  };
}
