/**
 * Every `rz-*` directive name, plugins' included, without the prefix. Grouped by kind,
 * each with where its definition lives.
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

/** Represents a directive name without the `data-rz-` prefix. */
export type DirectiveSlug = (typeof DIRECTIVE_SLUGS)[number];

/** Type guard to check if a given string is a valid DirectiveSlug. */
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

/** A render metadata namespace on the item reference. */
export type ItemNamespace = (typeof ITEM_NAMESPACES)[number];

/** Type guard to check if a given string is a valid ItemNamespace. */
export function isItemNamespace(key: string): key is ItemNamespace {
  return ITEM_NAMESPACES.includes(key as ItemNamespace);
}

export const KEY_BLOCKLIST = ['__proto__', 'constructor', 'prototype'];

/** Carries the `RenderFrame` of an `rz-render` instance context. */
export const RENDER_FRAME: unique symbol = Symbol(__DEV__ ? 'rz.renderFrame' : '');

/** List of valid DOM placement positions. */
export const PLACE_POSITIONS = [
  'innerHTML',
  'outerHTML',
  'beforebegin',
  'afterbegin',
  'beforeend',
  'afterend',
  'delete',
] as const;

/** Represents a valid DOM placement position. */
export type PlacePosition = (typeof PLACE_POSITIONS)[number];

/** Represents the parameters required to place content into the DOM. */
export interface PlaceOperation {
  targets: Element[];
  position: PlacePosition;
}

/** Default position for DOM placement when an explicit value isn't provided. */
export const DEFAULT_PLACE_POSITION: PlacePosition = 'innerHTML';

/**
 * Returns the canonical spelling of a placement position, or `null` for an unknown one.
 * Matches case-insensitively, as `insertAdjacentHTML` does, so `afterBegin` resolves.
 * The members mix cases (`innerHTML`, `beforeend`), so compare in lowercase and return
 * the member rather than transforming the input.
 */
export function toPlacePosition(value: string): PlacePosition | null {
  const lower = value.toLowerCase();
  return PLACE_POSITIONS.find((position) => position.toLowerCase() === lower) ?? null;
}

/** Web Storage areas the `persist` option accepts: `localStorage` and `sessionStorage`. */
export const PERSIST_STORAGES = ['local', 'session'] as const;

/** Represents a `persist` option token. */
export type PersistStorage = (typeof PERSIST_STORAGES)[number];

/** Type guard to check if a value is a valid PersistStorage. */
export function isPersistStorage(val: unknown): val is PersistStorage {
  return PERSIST_STORAGES.includes(val as PersistStorage);
}

/** List of valid standard HTTP methods. */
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

/** Represents a valid HTTP method string. */
export type HttpMethod = (typeof HTTP_METHODS)[number];

/** Type guard to check if a given string is a valid HttpMethod. */
export function isHttpMethod(key: string | undefined): key is HttpMethod {
  return HTTP_METHODS.includes(key?.toUpperCase() as HttpMethod);
}

/**
 * Methods RFC 9110 defines as safe, plus `QUERY` (RFC 10008). A safe request is a
 * read, so sending it twice can't cause a second side effect.
 */
export const SAFE_METHODS = [
  'GET',
  'HEAD',
  'OPTIONS',
  'QUERY',
] as const satisfies readonly HttpMethod[];

/** Represents a safe HTTP method string. */
export type SafeMethod = (typeof SAFE_METHODS)[number];

/** Type guard to check if a given string is a safe HTTP method. */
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
