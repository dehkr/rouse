import { warn } from './diagnostics';
import { isOwnDataProp, isPlainObject, toJSONValue } from './serializable';

/**
 * Deep-clones the serializable data in `input`. Calls `toJSON()`, and drops functions,
 * `undefined`, and accessors, though arrays hold `null` in their place. Any other
 * non-plain object becomes `{}`, with a dev warning.
 */
export function clone<T>(input: T, seen = new WeakMap(), path = 'root'): T {
  const obj = toJSONValue(input) as T;
  if (obj === null || typeof obj !== 'object') {
    return obj;
  }

  if (seen.has(obj as any)) {
    return seen.get(obj as any);
  }

  // As in `JSON.stringify`, functions, `undefined`, and holes become `null`
  if (Array.isArray(obj)) {
    const arr = [] as any[];
    seen.set(obj as any, arr);
    for (let i = 0; i < obj.length; i++) {
      const val = obj[i];
      arr[i] =
        typeof val === 'function' || val === undefined
          ? null
          : clone(val, seen, __DEV__ ? `${path}[${i}]` : '');
    }
    return arr as unknown as T;
  }

  if (!isPlainObject(obj)) {
    if (__DEV__) {
      warn(
        `Non-serializable value at '${path}'. Use plain objects, arrays, or primitives.`,
      );
    }
    return {} as T;
  }

  const result = {} as Record<string, any>;
  seen.set(obj as any, result);

  for (const key in obj) {
    if (!isOwnDataProp(obj as object, key)) {
      continue;
    }
    const val = (obj as Record<string, any>)[key];
    if (val !== undefined) {
      result[key] = clone(val, seen, __DEV__ ? `${path}.${key}` : '');
    }
  }

  return result as T;
}

/** Checks whether `obj` defines `key` as an accessor or method rather than plain data. */
export function hasAccessor(obj: object, key: string): boolean {
  return !isOwnDataProp(obj, key) && !!Object.getOwnPropertyDescriptor(obj, key);
}

/**
 * Patches `target` from `source`:
 * - `'replace'`: removes keys that `source` doesn't have
 * - `'merge'`: applies JSON Merge Patch (RFC 7396), where absent keys stay and `null` deletes
 *
 * For a merge, `shape` is the live store that `target` copies, such as for a baseline. Keys
 * that are accessors on the store are skipped on the copy too.
 */
export function patchState(
  target: Record<string, any>,
  source: Record<string, any>,
  action: 'replace' | 'merge' = 'replace',
  shape?: Record<string, any>,
) {
  if (action === 'replace') {
    for (const key of Object.keys(target)) {
      if (!isOwnDataProp(target, key)) {
        continue;
      }
      if (!Object.hasOwn(source, key)) {
        delete target[key];
      }
    }
    // Skip accessors so getter-only derived properties don't throw on write
    for (const key of Object.keys(source)) {
      if (key === '__proto__' || hasAccessor(target, key)) {
        continue;
      }
      target[key] = source[key];
    }
    return;
  }

  for (const sourceKey of Object.keys(source)) {
    if (!isOwnDataProp(source, sourceKey)) {
      continue;
    }

    const sourceVal = (source as Record<string, any>)[sourceKey];
    if (sourceVal === undefined) {
      continue;
    }

    // Skip derived state on target or on the live store it mirrors
    if (
      hasAccessor(target, sourceKey) ||
      (isPlainObject(shape) && hasAccessor(shape, sourceKey))
    ) {
      continue;
    }

    if (sourceVal === null) {
      delete target[sourceKey];
      continue;
    }

    const targetVal = target[sourceKey];
    const nestedShape = isPlainObject(shape) ? shape[sourceKey] : undefined;

    // Seed `{}` and merge into it, so nested `null`s delete instead of being assigned.
    // Re-read the key afterwards, so the merge goes through any proxy.
    if (isPlainObject(sourceVal)) {
      if (isPlainObject(targetVal)) {
        patchState(targetVal, sourceVal, 'merge', nestedShape);
      } else {
        target[sourceKey] = {};
        patchState(target[sourceKey], sourceVal, 'merge', nestedShape);
      }
    } else {
      target[sourceKey] = sourceVal;
    }
  }
}
