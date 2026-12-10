/*
 * The one definition of serializable data. `clone`, `patchState`, and the sync plugin's
 * `deepEqual` all use it, so snapshots, writes, and diffs agree, and a value always
 * compares equal to its own clone. Change what counts here, never at a call site.
 *
 * Plugins import this module directly, as the allow-list in `vite.config.ts` permits, so
 * each plugin bundles its own copy. Keep it stateless, or its state would exist twice.
 */

/**
 * Checks whether `obj[key]` is an own property holding data, not an accessor, function,
 * or `__proto__`.
 */
export function isOwnDataProp(obj: object, key: string): boolean {
  // Assigning `__proto__` sets the prototype, and reading it can return `Object.prototype`
  if (key === '__proto__') {
    return false;
  }
  const desc = Object.getOwnPropertyDescriptor(obj, key);
  if (!desc) {
    return false;
  }
  if (desc.get || desc.set) {
    return false;
  }
  if (typeof desc.value === 'function') {
    return false;
  }
  return true;
}

/** Checks whether `val` is a plain object. Arrays, Dates, Maps, and class instances aren't. */
export function isPlainObject(val: unknown): val is Record<string, any> {
  if (typeof val !== 'object' || val === null || Array.isArray(val)) {
    return false;
  }
  const proto = Object.getPrototypeOf(val);

  return proto === null || proto === Object.prototype;
}

/**
 * Converts objects that have a `toJSON` method, such as turning a `Date` into its ISO
 * string. All other values are returned unchanged.
 *
 * Plain objects and arrays are never converted. Callers copy them field by field, and
 * reading `toJSON` on a reactive proxy would track an unused key.
 */
export function toJSONValue(val: unknown): unknown {
  if (
    val === null ||
    typeof val !== 'object' ||
    Array.isArray(val) ||
    isPlainObject(val)
  ) {
    return val;
  }
  const { toJSON } = val as { toJSON?: unknown };
  return typeof toJSON === 'function' ? toJSON.call(val) : val;
}
