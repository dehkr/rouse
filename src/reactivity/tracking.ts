/*
 * Edit tracking: reports each write inside a store's data as the store's top-level key
 * it falls under (the root key). Backs the `edit` trigger and the sync plugin's
 * `edited` hook.
 *
 * - **Lazy hand-down:** the get and set traps hand the tracker to each nested object
 *   they return or store. An array hands it to its items at once, because array methods
 *   return items without the get trap.
 * - **First tracker wins:** an object shared by two stores reports to the store that
 *   handed it a tracker first.
 * - **Enumerable keys only:** `clone` leaves non-enumerable keys out of the sync
 *   baseline, so an edit under one would read dirty forever.
 */
import { getRaw, proxiable } from './reactive';

export const dirtyTrackers = new WeakMap<object, (rootKey: string) => void>();
export const objectRootKeys = new WeakMap<object, string>();

/**
 * Registers a callback to track mutations back to their root property.
 */
export function trackDirty<T extends object>(
  target: T,
  callback: (rootKey: string) => void,
) {
  dirtyTrackers.set(getRaw(target), callback);
}

/** Hands `tracker` to the object stored at `key` unless the key is non-enumerable. */
export function propagateTracker(
  target: object,
  key: string | symbol,
  child: object,
  tracker: (rootKey: string) => void,
  desc: PropertyDescriptor | undefined,
) {
  if (desc?.enumerable !== false) {
    adoptTracker(child, tracker, getRootKey(target, key));
  }
}

/** Hands `tracker` and `rootKey` to `child` and, for an array, to its items. */
export function adoptTracker(
  child: object,
  tracker: (rootKey: string) => void,
  rootKey: string,
) {
  const raw = getRaw(child);
  if (dirtyTrackers.has(raw)) {
    return;
  }

  dirtyTrackers.set(raw, tracker);
  objectRootKeys.set(raw, rootKey);

  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (proxiable(item)) {
        adoptTracker(item, tracker, rootKey);
      }
    }
  }
}

export function getRootKey(target: object, key: string | symbol) {
  return objectRootKeys.get(target) ?? String(key);
}
