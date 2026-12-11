import { endBatch, setActiveSub, startBatch } from 'alien-signals';
import { warn } from '../core/diagnostics';
import { isPlainObject } from '../core/serializable';
import { handlers } from './handlers';
import { type PersistOptions, resolvePersist, restore, startSaving } from './persist';

export type { PersistStorage } from './persist';

/** Options for `reactive()`. */
export type ReactiveOptions = PersistOptions;

const proxyCache = new WeakMap();
const rawCache = new WeakMap();

/**
 * Returns a deeply reactive proxy of a plain object or array. Other values are
 * returned as is. Pass `persist` and `persistKey` to keep the state across page loads.
 *
 * @throws If the `persist` options are invalid.
 *
 * @example
 * const state = reactive({ count: 0 });
 * const prefs = reactive({ theme: 'light' }, { persist: 'local', persistKey: 'prefs' });
 */
export function reactive<T extends object>(target: T, options?: ReactiveOptions): T {
  const persisted = options && resolvePersist(options);

  if (!proxiable(target) || rawCache.has(target) || proxyCache.has(target)) {
    if (__DEV__) {
      warnIgnoredInput(target, persisted?.key);
    }
    return toReactive(target);
  }

  // Restore before the proxy exists, so restoring triggers no effects
  if (persisted) {
    restore(target, persisted);
  }

  const proxy = toReactive(target);

  if (persisted) {
    startSaving(proxy, persisted);
  }

  return proxy;
}

/** Makes plain objects and arrays reactive. Other values pass through without a warning. */
export function toReactive<T>(target: T): T {
  if (!proxiable(target) || rawCache.has(target)) {
    return target;
  }

  let proxy = proxyCache.get(target);
  if (!proxy) {
    proxy = new Proxy(target, handlers as ProxyHandler<any>);
    proxyCache.set(target, proxy);
    rawCache.set(proxy, target);
  }
  return proxy as T;
}

/** Warns when `reactive()` can't make its argument reactive or can't persist it. */
function warnIgnoredInput(target: unknown, persistKey: string | undefined) {
  if (typeof target === 'object' && target !== null && !proxiable(target)) {
    warn(
      `reactive() can't make a '${(target as object).constructor?.name ?? 'object'}' instance reactive. Pass a plain object or array instead.`,
    );
  } else if (persistKey !== undefined) {
    warn(
      `Cannot persist '${persistKey}': pass a plain object or array that isn't already reactive.`,
    );
  }
}

/**
 * Checks whether `target` is a plain object or array. Class instances are excluded,
 * since proxying one breaks its `#private` fields.
 */
export function proxiable(target: unknown): target is object {
  return Array.isArray(target) || isPlainObject(target);
}

/** Returns the underlying raw object for a proxy, or `target` itself. */
export function getRaw<T>(target: T): T {
  const raw = rawCache.get(target as object);
  return raw ? (getRaw(raw) as T) : target;
}

/**
 * Runs `fn` untracked. Its reads don't subscribe the running effect, and effects it
 * creates survive that effect's re-runs.
 */
export function untracked<T>(fn: () => T): T {
  const prev = setActiveSub(undefined);
  try {
    return fn();
  } finally {
    setActiveSub(prev);
  }
}

/**
 * Runs `fn` and defers effects until it returns, so each effect runs at most once
 * for all the writes inside it. Returns `fn`'s result.
 *
 * - Reads inside `fn`, including computed values, return current state. Only effects
 *   wait, so the DOM updates when the outermost `batch()` returns.
 * - Nested calls run their effects once, when the outermost call returns.
 * - If `fn` throws, effects for the writes before the throw still run, and the error
 *   propagates.
 * - Writes after an `await` inside `fn` are not batched.
 *
 * @param fn - A synchronous function that writes state.
 */
export function batch<T>(fn: () => T): T {
  // Only the synchronous part of `fn` is batched. Don't add a scheduler or microtask
  // queue to stretch a batch across an `await`: writes outside `batch()` must update
  // the DOM before the next statement runs.
  startBatch();
  try {
    const result = fn();
    if (__DEV__ && typeof (result as { then?: unknown } | null)?.then === 'function') {
      warn(
        `batch() callback returned a promise. Writes after its first 'await' run unbatched. Wrap only synchronous updates inside batch().`,
      );
    }
    return result;
  } finally {
    endBatch();
  }
}
