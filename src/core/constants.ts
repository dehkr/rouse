/**
 * Every `rz-*` directive name (including plugins) without the prefix, grouped by kind
 * with where each definition lives.
 */
export const DIRECTIVE_SLUGS = [
  // Bound: `directives/`
  'attr',
  'class',
  'html',
  'model',
  'on',
  'prop',
  'render',
  'style',
  'text',
  // Standalone: `directives/`, or the owning plugin
  'fetch',
  'pull',
  'push',
  'sse',
  // Structural: `directives/rz-store.ts` and `dom/scope.ts`
  'scope',
  'store',
  // Config: the `read<Slug>` function, in the reader's module
  'close',
  'deposit',
  'disable',
  'headers',
  'indicator',
  'key',
  'place',
  'request',
  'send',
  'wake',
] as const;

/** Directive name without the `data-rz-` prefix. */
export type DirectiveSlug = (typeof DIRECTIVE_SLUGS)[number];

/** Checks whether `key` is a valid `DirectiveSlug`. */
export function isDirectiveSlug(key: string): key is DirectiveSlug {
  return DIRECTIVE_SLUGS.includes(key as DirectiveSlug);
}

/** Marks an app's root element. Bounds every ownership lookup, since apps can nest. */
export const APP_ROOT_SELECTOR = '[data-rouse-app]';

export const STORE_PREFIX = '@';
export const ITEM_PREFIX = '~';
/** The one name `~` takes: `~item` is the current render item. */
export const ITEM_NAME = 'item';

/**
 * Render metadata readable through the `::` namespace on the item (`~item::index`).
 * Kept small: the source value, CSS, or a key field covers the rest, and `last`
 * would subscribe every instance to the list's length.
 */
export const ITEM_NAMESPACES = ['index', 'position'] as const;

/** Render metadata namespace on the item reference. */
export type ItemNamespace = (typeof ITEM_NAMESPACES)[number];

/** Checks whether `key` is a valid `ItemNamespace`. */
export function isItemNamespace(key: string): key is ItemNamespace {
  return ITEM_NAMESPACES.includes(key as ItemNamespace);
}

export const KEY_BLOCKLIST = ['__proto__', 'constructor', 'prototype'];

/** Carries the `RenderFrame` of an `rz-render` instance context. */
export const RENDER_FRAME: unique symbol = Symbol(__DEV__ ? 'rz.renderFrame' : '');

/** Valid DOM placement positions. */
export const PLACE_POSITIONS = [
  'innerHTML',
  'outerHTML',
  'beforebegin',
  'afterbegin',
  'beforeend',
  'afterend',
  'delete',
] as const;

/** Valid DOM placement position. */
export type PlacePosition = (typeof PLACE_POSITIONS)[number];

/** Parameters for placing content into the DOM. */
export interface PlaceOperation {
  targets: Element[];
  position: PlacePosition;
}

/** Default DOM placement position when none is specified. */
export const DEFAULT_PLACE_POSITION: PlacePosition = 'innerHTML';

/**
 * Returns the canonical `PlacePosition` (matched case-insensitively like
 * `insertAdjacentHTML`), or `null` if unknown.
 */
export function toPlacePosition(value: string): PlacePosition | null {
  const lower = value.toLowerCase();
  return PLACE_POSITIONS.find((position) => position.toLowerCase() === lower) ?? null;
}

/** Web Storage targets accepted by `persist`. */
export const PERSIST_STORAGES = ['local', 'session'] as const;

/** Valid `persist` storage target. */
export type PersistStorage = (typeof PERSIST_STORAGES)[number];

/** Checks whether `val` is a valid `PersistStorage`. */
export function isPersistStorage(val: unknown): val is PersistStorage {
  return PERSIST_STORAGES.includes(val as PersistStorage);
}

/** Supported HTTP methods. */
export const HTTP_METHODS = [
  'GET',
  'POST',
  'PUT',
  'PATCH',
  'DELETE',
  'HEAD',
  'OPTIONS',
  'QUERY',
] as const;

/** Supported HTTP method string. */
export type HttpMethod = (typeof HTTP_METHODS)[number];

/** Checks whether `key` is a supported `HttpMethod`. */
export function isHttpMethod(key: string | undefined): key is HttpMethod {
  return HTTP_METHODS.includes(key?.toUpperCase() as HttpMethod);
}

/**
 * Safe HTTP methods per RFC 9110 plus `QUERY` (RFC 10008). Safe requests are reads and
 * can be retried without causing side effects.
 */
export const SAFE_METHODS = [
  'GET',
  'HEAD',
  'OPTIONS',
  'QUERY',
] as const satisfies readonly HttpMethod[];

/** Safe HTTP method string. */
export type SafeMethod = (typeof SAFE_METHODS)[number];

/** Checks whether `key` is a safe HTTP method. */
export function isSafeMethod(key: string | undefined): key is SafeMethod {
  return SAFE_METHODS.includes(key?.toUpperCase() as SafeMethod);
}

/**
 * Bare trigger modifiers that set a boolean `TriggerModifiers` field. Each names
 * its field directly except `stop-immediate`, whose kebab-case declarative
 * spelling maps to the camelCase `stopImmediate` at the parse site.
 */
export const FLAG_MODIFIERS = [
  'once',
  'capture',
  'passive',
  'outside',
  'self',
  'loose',
  'ctrl',
  'alt',
  'shift',
  'meta',
  'prevent',
  'stop',
  'stop-immediate',
  'leading',
  'trailing',
] as const;

export type FlagModifier = (typeof FLAG_MODIFIERS)[number];

export const isFlagModifier = (val: string): val is FlagModifier =>
  (FLAG_MODIFIERS as readonly string[]).includes(val);

/** Modifiers naming a host for the listener other than the element itself. */
export const LISTEN_TARGETS = ['window', 'document', 'root'] as const;

export type ListenTarget = (typeof LISTEN_TARGETS)[number];

export const isListenTarget = (val: string): val is ListenTarget =>
  (LISTEN_TARGETS as readonly string[]).includes(val);

/**
 * The methods the sync plugin adds to `app.stores`. Without the plugin, the dev build
 * stubs each with an install hint.
 */
export const SYNC_METHODS = [
  'baseline',
  'status',
  'isDirty',
  'config',
  'push',
  'pull',
  'revert',
  'commit',
] as const;

export type SyncMethod = (typeof SYNC_METHODS)[number];
