/*
 * Edit tracking: reports each write inside a store's data as the store's top-level key
 * it falls under (the root key). Backs the `edit` trigger and the sync plugin's
 * `edited` hook.
 *
 * - **Parent links, checked on report:** each object records the parents and keys it
 *   was read or stored under. An edit walks the links up to every store root and drops
 *   any link whose parent no longer holds the object. An object moved to another key,
 *   held under several keys, or shared by several stores reports to each place it
 *   sits now. A removed object reports nothing.
 * - **Lazy linking:** the get and set traps link each nested object they return or
 *   store. An array links its items at once, because array methods return items
 *   without the get trap.
 * - **Array links have no key:** mutators move items between indices without the set
 *   trap, so a link to an array checks that the array still contains the item.
 * - **Array membership is cached:** the first check after an array changes scans it,
 *   and the second caches its items, so editing every item costs one pass. Every write
 *   drops the cache, even on an untracked array, since the array can rejoin a store.
 * - **Enumerable keys only:** `clone` leaves non-enumerable keys out of the sync
 *   baseline, so an edit under one would read dirty forever.
 */

import { getRaw, proxiable } from './reactive';

type Report = (rootKey: string) => void;

/** Edit callbacks keyed by store root. */
const reporters = new WeakMap<object, Report>();
/** Parents of each linked object, with the keys it sits under (none for an array). */
const parents = new WeakMap<object, Map<object, Set<string | symbol>>>();
/** Raw items of each checked array. `null` marks one scan since the array last changed. */
const contents = new WeakMap<object, Set<unknown> | null>();

/** Registers `callback` to receive the root key of each edit inside `target`. */
export function trackDirty<T extends object>(target: T, callback: Report) {
  reporters.set(getRaw(target), callback);
}

/** Links the object read from `key` to `target`. */
export function propagateTracker(
  target: object,
  key: string | symbol,
  child: object,
  desc: PropertyDescriptor | undefined,
) {
  if (isTracked(target) && desc?.enumerable !== false) {
    link(child, target, key);
  }
}

/** Reports a write or delete at `key`, and links a stored object to `target`. */
export function reportEdit(
  target: object,
  key: string | symbol,
  value?: unknown,
  desc?: PropertyDescriptor,
) {
  contents.delete(target);
  if (isTracked(target)) {
    report(target, key);
    if (proxiable(value) && desc?.enumerable !== false) {
      link(value, target, key);
    }
  }
}

/** Reports an array mutator call and links inserted objects, which bypass the `set` trap. */
export function reportArrayEdit(raw: unknown[], args: unknown[]) {
  contents.delete(raw);
  if (isTracked(raw)) {
    report(raw);
    for (const arg of args) {
      if (proxiable(arg)) {
        link(arg, raw);
      }
    }
  }
}

function isTracked(raw: object): boolean {
  return reporters.has(raw) || parents.has(raw);
}

/** Records `parent` as a parent of `child` under `key`, linking a new array's items. */
function link(child: object, parent: object, key?: string | symbol) {
  const raw = getRaw(child);
  const isNew = !isTracked(raw);

  let links = parents.get(raw);
  if (!links) {
    parents.set(raw, (links = new Map()));
  }
  let keys = links.get(parent);
  if (!keys) {
    links.set(parent, (keys = new Set()));
  }
  if (key !== undefined && !Array.isArray(parent)) {
    keys.add(key);
  }

  if (isNew && Array.isArray(raw)) {
    for (const item of raw) {
      if (proxiable(item)) {
        link(item, raw);
      }
    }
  }
}

/** Calls each store's callback once per root key that holds `raw`. */
function report(raw: object, key?: string | symbol) {
  const found = new Map<Report, Set<string>>();
  collectRoots(raw, key, found, new Set());
  found.forEach((rootKeys, callback) => rootKeys.forEach((rootKey) => callback(rootKey)));
}

/** Walks the parent links up from `raw`, pruning links its parents no longer hold. */
function collectRoots(
  raw: object,
  key: string | symbol | undefined,
  found: Map<Report, Set<string>>,
  seen: Set<object>,
) {
  // Check the reporter before `seen`: a root reached under two keys reports both
  const callback = reporters.get(raw);
  if (callback && key !== undefined) {
    let rootKeys = found.get(callback);
    if (!rootKeys) {
      found.set(callback, (rootKeys = new Set()));
    }
    rootKeys.add(String(key));
  }

  const links = parents.get(raw);
  if (seen.has(raw) || !links) {
    return;
  }
  seen.add(raw);

  for (const [parent, keys] of links) {
    if (Array.isArray(parent)) {
      if (holds(parent, raw)) {
        collectRoots(parent, undefined, found, seen);
      } else {
        links.delete(parent);
      }
      continue;
    }
    for (const parentKey of keys) {
      if (getRaw((parent as Record<string | symbol, unknown>)[parentKey]) === raw) {
        collectRoots(parent, parentKey, found, seen);
      } else {
        keys.delete(parentKey);
      }
    }
    if (!keys.size) {
      links.delete(parent);
    }
  }
  if (!links.size) {
    parents.delete(raw);
  }
}

/** Checks whether `array` holds `raw`. */
function holds(array: unknown[], raw: object): boolean {
  let items = contents.get(array);
  if (items === undefined) {
    contents.set(array, null);
    return array.some((item) => getRaw(item) === raw);
  }
  if (items === null) {
    contents.set(array, (items = new Set(array.map(getRaw))));
  }
  return items.has(raw);
}
