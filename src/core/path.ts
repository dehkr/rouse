import { KEY_BLOCKLIST } from './constants';
import { warn } from './diagnostics';

const MAX_CACHE_SIZE = 500;
const pathCache = new Map<string, string[]>();

/** Resolves a dot-notation path to a value. */
export function getNestedVal<T = unknown>(
  obj: any,
  path: string | undefined,
): T | undefined {
  if (obj == null || !path) {
    return undefined;
  }

  const parts = getPathParts(path);
  let current = obj;

  for (const part of parts) {
    if (current == null) {
      return undefined;
    }
    current = current[part];
  }

  return current as T;
}

/** Sets a value at a dot-notation path, creating intermediate objects as needed. */
export function setNestedVal(obj: any, path: string | undefined, value: any): void {
  if (!obj || typeof obj !== 'object' || !path) {
    return;
  }

  const parts = getPathParts(path);
  const lastKey = parts[parts.length - 1];

  if (lastKey === undefined || KEY_BLOCKLIST.includes(lastKey)) {
    return;
  }

  let current = obj;

  for (let i = 0; i < parts.length - 1; i++) {
    const part = parts[i] as string;
    if (KEY_BLOCKLIST.includes(part)) {
      return;
    }

    if (!(part in current) || current[part] == null) {
      current[part] = {};
    } else if (typeof current[part] !== 'object') {
      if (__DEV__) {
        warn(`Cannot write to '${path}': '${part}' is a primitive.`);
      }
      return;
    }
    current = current[part];
  }
  current[lastKey] = value;
}

/**
 * Returns the first segment of a dot path, or `undefined` if the path is empty. Maps a
 * nested path back to its store or scope key.
 */
export function getPathRoot(path: string | undefined): string | undefined {
  if (!path) {
    return;
  }
  return getPathParts(path)[0];
}

/**
 * Splits `path` on `.` and caches the result, evicting the oldest entry first. Bracket
 * syntax isn't parsed, so `list[0]` is one segment. Don't mutate the returned array.
 */
export function getPathParts(path: string): string[] {
  let parts = pathCache.get(path);
  if (!parts) {
    parts = path.split('.');
    if (pathCache.size >= MAX_CACHE_SIZE) {
      const firstKey = pathCache.keys().next().value as string;
      pathCache.delete(firstKey);
    }
    pathCache.set(path, parts);
  }

  return parts;
}
