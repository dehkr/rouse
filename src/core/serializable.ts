/*
 * The one definition of serializable data. `clone`, `patchState`, and the sync
 * plugin's `deepEqual` read it, so they agree on what a snapshot keeps, a diff
 * compares, and a write copies, and a value always compares equal to its own clone.
 * Change what counts here, never at a call site.
 *
 * Plugins import this module directly (the allow-list in `vite.config.ts`), so each
 * plugin bundles its own copy. Keep it stateless: module state would exist twice.
 */

/**
 * Checks whether `obj[key]` is a serializable own data property (excludes accessors
 * and functions).
 */
export function isOwnDataProp(obj: object, key: string): boolean {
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

/**
 * Checks whether `val` is a plain object (excludes arrays, Dates, Maps, and class
 * instances).
 */
export function isPlainObject(val: unknown): val is Record<string, any> {
  if (typeof val !== 'object' || val === null || Array.isArray(val)) {
    return false;
  }
  const proto = Object.getPrototypeOf(val);

  return proto === null || proto === Object.prototype;
}

/**
 * Returns the JSON-serializable representation of `val` (calling `toJSON()` on objects
 * like `Date`). Plain objects and arrays are returned as-is because callers copy them
 * field-by-field, and reading `toJSON` on a reactive proxy would track an unused key.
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
