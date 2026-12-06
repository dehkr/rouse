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

/**
 * A store's edit callback, with the root key for objects below the store's top level.
 * Every object under one root key shares one record.
 */
interface Tracker {
  report: (rootKey: string) => void;
  root?: string;
}

const trackers = new WeakMap<object, Tracker>();

/** Registers `callback` to receive the root key of each edit inside `target`. */
export function trackDirty<T extends object>(
  target: T,
  callback: (rootKey: string) => void,
) {
  trackers.set(getRaw(target), { report: callback });
}

/** Hands `target`'s tracker to the object read from `key`. */
export function propagateTracker(
  target: object,
  key: string | symbol,
  child: object,
  desc: PropertyDescriptor | undefined,
) {
  const tracker = trackers.get(target);
  if (tracker && desc?.enumerable !== false) {
    adopt(child, tracker, key);
  }
}

/** Reports a write or delete at `key`, and hands the tracker to a stored object. */
export function reportEdit(
  target: object,
  key: string | symbol,
  value?: unknown,
  desc?: PropertyDescriptor,
) {
  const tracker = trackers.get(target);
  if (tracker) {
    tracker.report(tracker.root ?? String(key));
    if (proxiable(value) && desc?.enumerable !== false) {
      adopt(value, tracker, key);
    }
  }
}

/**
 * Reports an array mutator call, and hands the tracker to `args` that are objects.
 * Inserted items bypass the set trap. A mutator's other arguments are indices,
 * counts, or a comparator.
 */
export function reportArrayEdit(raw: unknown[], args: unknown[]) {
  const tracker = trackers.get(raw);
  if (tracker) {
    // Stores can't be arrays, so a tracked array always has a root key
    tracker.report(tracker.root!);
    for (const arg of args) {
      if (proxiable(arg)) {
        adopt(arg, tracker);
      }
    }
  }
}

/** Hands `parent`'s tracker, rooted at `key` on a store's top level, to `child`. */
function adopt(child: object, parent: Tracker, key?: string | symbol) {
  const raw = getRaw(child);
  if (trackers.has(raw)) {
    return;
  }

  const tracker = parent.root ? parent : { report: parent.report, root: String(key) };
  trackers.set(raw, tracker);

  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (proxiable(item)) {
        adopt(item, tracker);
      }
    }
  }
}
