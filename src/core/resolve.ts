import type { DirectiveSlug, Scope } from '../types';
import { ITEM_NAME, ITEM_PREFIX, isItemNamespace, STORE_PREFIX } from './constants';
import { warn } from './diagnostics';
import { needsPlugin, PLUGIN_NAMESPACES } from './plugins';
import { getNestedVal, getPathParts, setNestedVal } from './path';
import { renderFrame, renderItem, renderParent } from './render-context';
import type { StoreManager } from '../store';

// Compared by identity, and not frozen: `writeState` refuses a bare local write against
// it, which freezing would turn into a throw
export const EMPTY_SCOPE = {} as Scope;
const warnedWrites = new Set<string>();
// Latched per app: a missing namespace would otherwise warn on every effect run
const warnedNamespaces = new WeakSet<StoreManager>();

/**
 * Resolves a path against a global store, a local scope, or a render item. Never
 * warns on a miss: it runs inside effects, where a warning would repeat on every
 * evaluation.
 */
export function resolveState<T = unknown>(
  path: string,
  scope: Scope,
  storeManager: StoreManager,
): T | undefined {
  const isItem = path.startsWith(ITEM_PREFIX);

  // Fallback to local scope state
  if (!isItem && !path.startsWith(STORE_PREFIX)) {
    return getNestedVal<T>(scope, path);
  }

  const { source, namespace, nestedPath } = parseDataSourcePath(path);

  if (isItem && source !== ITEM_NAME) {
    return undefined;
  }

  let resolved: unknown;
  if (isItem) {
    resolved = namespace ? resolveItemNamespace(namespace, scope) : renderItem(scope);
  } else {
    resolved = namespace
      ? resolveStoreNamespace(source, namespace, storeManager)
      : storeManager.get(source);
  }

  return nestedPath ? getNestedVal<T>(resolved, nestedPath) : (resolved as T | undefined);
}

/**
 * Resolves the `::` namespace of a render item reference. `index` is the
 * instance's zero-based position, `position` starts at one.
 */
function resolveItemNamespace(namespace: string, scope: Scope) {
  const frame = renderFrame(scope);
  if (!frame || !isItemNamespace(namespace)) {
    return undefined;
  }

  return namespace === 'index' ? frame.index : frame.index + 1;
}

/**
 * Resolves the `::` namespace of a store reference through the app's table. An
 * unknown namespace resolves to `undefined`.
 */
function resolveStoreNamespace(
  storeName: string,
  namespace: string,
  storeManager: StoreManager,
) {
  const resolver = storeManager._namespaces.get(namespace);

  if (__DEV__ && !resolver && !warnedNamespaces.has(storeManager)) {
    const plugin = PLUGIN_NAMESPACES.get(namespace);
    if (plugin) {
      warnedNamespaces.add(storeManager);
      warn(`'@${storeName}::${namespace}' ${needsPlugin(plugin)}`);
    }
  }

  return resolver?.(storeName);
}

/**
 * Writes a value to a global store, a local scope, or a render item.
 *
 * **Note:** Currently this is used exclusively as the write path for `rz-model`.
 * The warnings reflect that. They should be updated if another caller is added.
 */
export function writeState(
  path: string,
  value: unknown,
  scope: Scope,
  storeManager: StoreManager,
): void {
  const isItem = path.startsWith(ITEM_PREFIX);

  // Render item or global store
  if (isItem || path.startsWith(STORE_PREFIX)) {
    const { source, namespace, nestedPath } = parseDataSourcePath(path);
    if (isItem && source !== ITEM_NAME) {
      return;
    }

    if (namespace) {
      if (__DEV__) {
        warnWriteOnce(
          path,
          `rz-model: cannot write to '${path}'. The '${namespace}' namespace is read-only.`,
        );
      }
      return;
    }

    if (!nestedPath) {
      if (__DEV__) {
        warnWriteOnce(
          path,
          `rz-model: cannot use '${path}' because it overwrites the entire ${isItem ? 'render item' : 'store'}. Bind to a field instead.`,
        );
      }
      return;
    }

    const target = isItem ? renderItem(scope) : storeManager.get(source);

    // Warns if the item field, the store, or the store key doesn't exist
    if (!hasNestedKey(target, nestedPath)) {
      if (__DEV__) {
        warnWriteOnce(
          path,
          isItem
            ? `rz-model: '${path}' could not be resolved. Field does not exist on the render item.`
            : `rz-model: cannot resolve '${path}' on '${source}'. One or both may be undefined.`,
        );
      }
      return;
    }

    setNestedVal(target, nestedPath, value);
    return;
  }

  // Fallback to local scope state
  if (renderParent(scope) === EMPTY_SCOPE) {
    if (__DEV__) {
      warnWriteOnce(
        path,
        `rz-model: '${path}' used outside of a scope. Use '@' to target a store.`,
      );
    }
    return;
  }

  if (!hasNestedKey(scope, path)) {
    if (__DEV__) {
      warnWriteOnce(path, `rz-model: '${path}' does not exist on the scope.`);
    }
    return;
  }

  setNestedVal(scope, path, value);
}

/**
 * Checks if `path` resolves to an existing key on `obj`. Guards `writeState` against
 * `rz-model` writes to non-existent fields. `setNestedVal` would otherwise create
 * them. Server-driven creates bypass `writeState`, so they're unaffected.
 */
function hasNestedKey(obj: unknown, path: string): boolean {
  const parts = getPathParts(path);
  let current = obj as any;

  for (let i = 0; i < parts.length - 1; i++) {
    if (current == null || typeof current !== 'object') {
      return false;
    }
    current = current[parts[i] as string];
  }

  return (
    current != null &&
    typeof current === 'object' &&
    (parts[parts.length - 1] as string) in current
  );
}

/**
 * Dedupes per-keystroke `rz-model` repeat warnings.
 */
function warnWriteOnce(path: string, message: string): void {
  if (warnedWrites.has(path)) {
    return;
  }
  warnedWrites.add(path);
  warn(message);
}

/**
 * Parses a prefixed data-source path into the source it names, the `::`
 * namespace it addresses (if any), and the nested dot-path into whichever of
 * the two.
 *
 * @example
 * parseDataSourcePath('@cart.items.total');
 * // { source: 'cart', namespace: null, nestedPath: 'items.total' }
 *
 * parseDataSourcePath('@cart::status.syncing');
 * // { source: 'cart', namespace: 'status', nestedPath: 'syncing' }
 */
export function parseDataSourcePath(value: string): {
  source: string;
  namespace: string | null;
  nestedPath: string;
} {
  const path = value.slice(1);

  // `parseDirectiveValue` splits a `key: value` pair only on a colon followed
  // by whitespace, so `::` is safe as a namespace operator.
  const nsIndex = path.indexOf('::');

  if (nsIndex !== -1) {
    const rest = path.slice(nsIndex + 2);
    const dot = rest.indexOf('.');
    return {
      source: path.slice(0, nsIndex),
      namespace: dot === -1 ? rest : rest.slice(0, dot),
      nestedPath: dot === -1 ? '' : rest.slice(dot + 1),
    };
  }

  const dotIndex = path.indexOf('.');

  if (dotIndex === -1) {
    return { source: path, namespace: null, nestedPath: '' };
  }

  return {
    source: path.slice(0, dotIndex),
    namespace: null,
    nestedPath: path.slice(dotIndex + 1),
  };
}

/**
 * Parses a store reference at a site where only store data is valid. Warns and
 * returns `null` when the reference names a namespace (`@cart::status`). The
 * rejection runs in every build, so never gate a call site with `__DEV__`.
 */
export function parseStoreRef(
  ref: string,
  slug?: DirectiveSlug,
): { source: string; nestedPath: string } | null {
  const { source, namespace, nestedPath } = parseDataSourcePath(ref);

  if (namespace) {
    if (__DEV__) {
      warn(
        `${slug ? `rz-${slug}: ` : ''}'${ref}' references the '${namespace}' namespace. Use '@${source}' to reference store data.`,
      );
    }
    return null;
  }

  return { source, nestedPath };
}

/**
 * Resolves a reference to a whole store (`@cart`) into the store's name. Warns and
 * returns `null` when `ref` isn't a store reference, names a namespace, or names a
 * path. A server changes one field by nesting it in its payload, so a whole store is
 * always enough. Don't accept a path.
 *
 * @param label - Leads the warnings in place of `rz-<slug>`, for a response header.
 */
export function parseStoreName(
  ref: string,
  slug: DirectiveSlug,
  el: Element,
  label?: string,
): string | null {
  const parsed = ref.startsWith(STORE_PREFIX) ? parseStoreRef(ref, slug) : undefined;
  // A namespace, which `parseStoreRef` already warned about
  if (parsed === null) {
    return null;
  }

  const lead = __DEV__ ? (label ?? `rz-${slug}`) : '';

  if (!parsed?.source) {
    if (__DEV__) {
      warn(`${lead}: '${ref}' isn't a store reference. Use '@name'.`, el);
    }
    return null;
  }

  if (parsed.nestedPath) {
    if (__DEV__) {
      warn(
        `${lead}: '${ref}' names a path. Use the whole store, '@${parsed.source}'.`,
        el,
      );
    }
    return null;
  }

  return parsed.source;
}
