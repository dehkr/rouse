import { warn } from './diagnostics';
import { isOwnDataProp, isPlainObject, toJSONValue } from './serializable';

/**
 * Deep-clones `input` with JSON serialization semantics (honoring `toJSON()` and
 * stripping functions, `undefined`, and accessors). Non-plain objects become `{}` with
 * a dev warning.
 */
export function clone<T>(input: T, seen = new WeakMap(), path = 'root'): T {
  const obj = toJSONValue(input) as T;
  if (obj === null || typeof obj !== 'object') {
    return obj;
  }

  if (seen.has(obj as any)) {
    return seen.get(obj as any);
  }

  // Convert functions/undefined/holes to null to match JSON array serialization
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
 * Patches `target` from `source`. `'replace'` removes absent keys; `'merge'` applies
 * JSON Merge Patch (RFC 7396) semantics where absent keys stay and `null` deletes.
 *
 * When merging, `shape` mirrors a live store so derived accessors on the live store are
 * skipped on plain copies (such as baselines) too.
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
      if (hasAccessor(target, key)) {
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

    // Seed `{}` and recurse rather than assigning `sourceVal` directly so nested `null`
    // deletions still run; re-read `target[sourceKey]` to traverse through any proxy.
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
