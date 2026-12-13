/*
 * Core stores: the registry, `update()`, `deposit()`, `persist`, the edit tracking behind
 * the `edit` trigger, and `rz-store`. Sync (baselines, dirty status, push and pull)
 * belongs to the sync plugin, reached only through `_hooks`. Don't read or write sync
 * state here.
 *
 * Every framework write goes through `#frameworkWrite`, which keeps it out of `edit` and
 * calls exactly one hook: `reseeded`, `deposited`, or `patched`. A second hook for the
 * same write would make sync recompute dirty status twice. Every `rz:store:patch:*`
 * dispatch goes through `_dispatchPatchEvent`.
 */

import {
  type PersistOptions,
  resolvePersist,
  restore,
  startSaving,
} from './reactivity/persist';
import { batch, reactive, untracked } from './reactivity/reactive';
import { trackDirty } from './reactivity/tracking';
import type { LifecycleEventMap, RouseResponse, StorePatchEvent, VoidFn } from './types';
import type { RouseApp } from './app';
import { err, fail, warn } from './core/diagnostics';
import { getDirectiveValue, hasDirective } from './core/elements';
import { parseStoreValue } from './core/parser';
import { needsPlugin } from './core/plugins';
import { dispatchFrom } from './core/dispatch';
import { isPlainObject } from './core/serializable';
import { clone, patchState } from './core/state';

/** Receives the store roots that changed in one batch of user edits. */
export type EditListener = (roots: ReadonlySet<string>) => void;

/**
 * Options added to `app.store()` by plugins. Empty by default, so plugin options like
 * `url` are type errors until the plugin is imported.
 */
export interface StoreOptions {}

/**
 * Endpoint declared on a `<script data-rz-store>`. Consumed by the sync plugin, which
 * reads the script's request options directly from `StoreEntry.el`.
 */
export interface DeclaredSync {
  url?: string;
}

/** @internal */
export interface StoreEntry {
  name: string;
  data: any;
  /**
   * The `<script data-rz-store>` that declared the store. Kept after the script leaves the
   * page, to tell a replacement from a duplicate.
   */
  el?: Element;
  listeners?: Set<EditListener>;
  touched?: Set<string>;
  /** Stops saving to Web Storage. Set only on a store created with `persist`. */
  stopSaving?: VoidFn;
}

/**
 * Lifecycle hooks where a plugin extends core stores. Core calls each hook that is set
 * and skips the rest.
 *
 * @internal
 */
export interface StoreHooks {
  /**
   * Runs before a store registers; throwing rejects it. `policy` is undefined when no
   * config was passed, and `entry.el` is set for `<script data-rz-store>` declarations.
   */
  created(entry: StoreEntry, policy: StoreOptions | undefined, persisted: boolean): void;
  /**
   * Runs when a `<script data-rz-store>` re-declares the store; `entry.el` already
   * points to the new script.
   */
  redeclared(entry: StoreEntry, policy: DeclaredSync): void;
  /** Runs after `update()` or a re-declared script replaces the store's data. */
  reseeded(entry: StoreEntry): void;
  /**
   * Runs after any other framework write (excluding reseeds and deposits), with the
   * changed roots or `undefined` if any root may have changed.
   */
  patched(entry: StoreEntry, roots?: Iterable<string>): void;
  /**
   * Runs inside a deposit's batch after `applied` (the payload returned by
   * `rz:store:patch:before`) is merged. `received` is a copy of the pre-listener payload.
   */
  deposited(entry: StoreEntry, received: object, applied: object): void;
  /** Runs before edit listeners after a batch of user edits touches `roots`. */
  edited(entry: StoreEntry, roots: ReadonlySet<string>): void;
  /** Runs as the store is removed, while it's still registered. */
  removed(entry: StoreEntry): void;
}

/**
 * Warns in development for sync options or script request directives used without the
 * sync plugin. Gate calls with `__DEV__`.
 */
function warnSyncOptions(storeName: string, policy: object, el?: Element) {
  Object.keys(policy).forEach((key) =>
    warn(`Store '${storeName}': '${key}' ${needsPlugin('sync')}`),
  );
  if (!el) {
    return;
  }
  for (const slug of ['headers', 'request'] as const) {
    if (hasDirective(el, slug)) {
      warn(`rz-store: data-rz-${slug} ${needsPlugin('sync')}`, el);
    }
  }
}

/**
 * Throws unless `state` is a plain object. `reactive()` leaves class instances, `Map`,
 * and `Date` unproxied, and root arrays break dirty tracking and merge index-by-index
 * during sync.
 */
function assertStoreState(storeName: string, state: unknown) {
  if (!isPlainObject(state)) {
    fail(`Store '${storeName}' must be a plain object.`);
  }
}

/**
 * Manages an app's stores by name (`app.stores`). Scoped per app so stores stay isolated.
 */
export class StoreManager {
  private app: RouseApp;

  /**
   * Resolvers for `@store::name` reads, keyed by namespace and registered by plugins.
   *
   * @internal
   */
  _namespaces = new Map<string, (storeName: string) => unknown>();

  /**
   * Store lifecycle hooks set by plugins during installation.
   *
   * Currently assigned as a single object by the sync plugin. If additional plugins
   * need to observe store lifecycles, convert each hook into a subscriber list invoked
   * sequentially by `StoreManager`, so one installation can't silently overwrite another.
   *
   * @internal
   */
  _hooks: Partial<StoreHooks> = {};

  #stores = new Map<string, StoreEntry>();
  #pendingFlush = new Set<StoreEntry>();
  #isPatching = false;

  constructor(app: RouseApp) {
    this.app = app;
  }

  /**
   * Returns `true` while `entry` is the store registered under its name.
   *
   * @internal
   */
  _isRegistered(entry: StoreEntry): boolean {
    return this.#stores.get(entry.name) === entry;
  }

  /**
   * Looks up a store without warning when missing (use `_getStore` to warn).
   *
   * @internal
   */
  _find(storeName: string | null | undefined) {
    return storeName == null ? undefined : this.#stores.get(storeName);
  }

  /**
   * Looks up a store and warns in development if missing; `action` names the attempted
   * operation in the warning.
   *
   * @internal
   */
  _getStore(storeName: string | null | undefined, action?: string) {
    const entry = this._find(storeName);
    if (__DEV__ && !entry) {
      warn(
        !storeName
          ? 'Store name is missing.'
          : action
            ? `Cannot ${action} store '${storeName}': store not found.`
            : `Store '${storeName}' not found.`,
      );
    }
    return entry;
  }

  /**
   * Dispatches an `rz:store:patch:*` event from the store's element, or the app root.
   *
   * @internal
   */
  _dispatchPatchEvent<E extends StorePatchEvent>(
    entry: StoreEntry,
    eventName: E,
    detail: LifecycleEventMap[E],
    options?: CustomEventInit,
  ): CustomEvent<LifecycleEventMap[E]> {
    const target = entry.el ?? this.app.root;

    return dispatchFrom(
      target,
      this.app.root,
      eventName,
      detail as any,
      options,
    ) as CustomEvent<LifecycleEventMap[E]>;
  }

  /**
   * Runs a framework write, then calls the `patched` hook for `roots` or the whole store.
   *
   * @internal
   */
  _withPatchGuard(entry: StoreEntry, fn: VoidFn, roots?: Iterable<string>) {
    this.#frameworkWrite(fn, () => this._hooks.patched?.(entry, roots));
  }

  /** Runs `fn` with edit tracking suppressed, then calls `report` in the same batch. */
  #frameworkWrite(fn: VoidFn, report: VoidFn) {
    batch(() => {
      this.#isPatching = true;
      try {
        fn();
      } finally {
        this.#isPatching = false;
        report();
      }
    });
  }

  /**
   * Queues a microtask flush so synchronous writes coalesce into one `edited` hook and
   * listener pass.
   */
  #scheduleFlush(entry: StoreEntry) {
    const wasEmpty = this.#pendingFlush.size === 0;
    this.#pendingFlush.add(entry);
    if (!wasEmpty) {
      return;
    }

    queueMicrotask(() => {
      // Cleared before iterating so a throwing listener can't stall later flushes
      const flushing = [...this.#pendingFlush];
      this.#pendingFlush.clear();

      for (const pending of flushing) {
        // Cleared before notifying so writes inside listeners start a fresh batch. A store
        // queued again by another store's listener can arrive with nothing touched.
        const touched = pending.touched ?? new Set<string>();
        pending.touched = undefined;

        this._hooks.edited?.(pending, touched);
        pending.listeners?.forEach((callback) => callback(touched));
      }
    });
  }

  /**
   * Subscribes to user edits of a store and returns an unsubscribe function. Warns and
   * returns a no-op if the store does not exist yet (e.g., script stores listened to
   * before `start()`).
   *
   * @internal
   */
  _onEdit(storeName: string | null | undefined, callback: EditListener): VoidFn {
    const entry = this._getStore(storeName);
    if (!entry) {
      return () => {};
    }

    const listeners = (entry.listeners ??= new Set());
    listeners.add(callback);
    return () => {
      listeners.delete(callback);
      if (listeners.size === 0 && entry.listeners === listeners) {
        entry.listeners = undefined;
      }
    };
  }

  /**
   * Registers a store and returns its reactive proxy; `el` is set only for
   * `<script data-rz-store>` declarations.
   *
   * @internal
   */
  _create<T extends object = any>(
    storeName: string,
    state: T,
    config?: StoreOptions & PersistOptions,
    el?: Element,
  ): T {
    if (this.#stores.has(storeName)) {
      fail(`Store '${storeName}' already exists.`);
    }
    assertStoreState(storeName, state);

    const { persist, persistKey, ...policy } = config ?? {};
    const persisted = resolvePersist({ persist, persistKey } as PersistOptions);

    // Dots in store names are parsed as path separators outside `app.stores`
    if (__DEV__ && storeName.includes('.')) {
      warn(
        `Store name '${storeName}' contains a dot, so '@${storeName}' and { edit: '${storeName}' } read as store '${storeName.slice(0, storeName.indexOf('.'))}'. Use a name without dots.`,
      );
    }

    const { created } = this._hooks;
    if (persisted) {
      restore(state, persisted);
    }

    const proxyState = reactive(state);
    const entry = { name: storeName, data: proxyState } as StoreEntry;
    if (el) {
      entry.el = el;
    }

    // Run before registering so a rejecting hook leaves no partial state
    if (created) {
      created(entry, config && policy, !!persisted);
    } else if (__DEV__) {
      warnSyncOptions(storeName, policy, el);
    }

    this.#stores.set(storeName, entry);

    // Guard against detached references kept after `remove()`, and skip flushing when no one is listening
    trackDirty(proxyState, (rootKey: string) => {
      if (this.#isPatching || !this._isRegistered(entry)) {
        return;
      }
      if (!entry.listeners && !this._hooks.edited) {
        return;
      }
      entry.touched ??= new Set();
      entry.touched.add(rootKey);
      this.#scheduleFlush(entry);
    });

    if (persisted) {
      // Run untracked so stores created inside a scope keep saving after scope teardown
      entry.stopSaving = untracked(() => startSaving(proxyState, persisted));
    }

    return entry.data;
  }

  /**
   * Applies a `<script data-rz-store>`, creating the store or re-declaring it if
   * replacing its own detached script.
   *
   * @internal
   */
  _declare(el: Element) {
    const parsed = parseStoreValue(getDirectiveValue(el, 'store'));
    if (!parsed) {
      if (__DEV__) {
        warn(`rz-store: value is missing or empty.`, el);
      }
      return;
    }

    const { name: storeName, url } = parsed;
    const declared: DeclaredSync = url ? { url } : {};
    const textContent = el.textContent?.trim();

    // Errors log in production since a rejected store leaves its bindings empty with no explanation
    let state: object | undefined;
    if (textContent) {
      try {
        state = JSON.parse(textContent);
      } catch (error) {
        err(`rz-store: invalid JSON in store '${storeName}'.`, el, error);
        return;
      }
      if (!isPlainObject(state)) {
        err(`rz-store: store '${storeName}' must be a JSON object.`, el);
        return;
      }
    }

    const entry = this.#stores.get(storeName);
    if (!entry) {
      this._create(storeName, state ?? {}, declared, el);
      return;
    }

    // A script re-seeds its store when it reconnects or replaces a detached one. A second
    // owner warns where `app.store()` throws, so one bad partial can't abort the scan.
    if (!entry.el || (entry.el !== el && entry.el.isConnected)) {
      if (__DEV__) {
        warn(
          entry.el
            ? `rz-store: store '${storeName}' is already declared by another <script> on the page. This one is ignored.`
            : `rz-store: store '${storeName}' was created in JS, so this <script> is ignored.`,
          el,
        );
      }
      return;
    }

    if (state) {
      this.#reseed(entry, state);
    }

    entry.el = el;

    const { redeclared } = this._hooks;
    if (redeclared) {
      redeclared(entry, declared);
    } else if (__DEV__) {
      warnSyncOptions(storeName, declared, el);
    }
  }

  /**
   * Replaces the store's data without sending a request. With the `sync` plugin, also
   * resets the baseline for `revert()` and clears unsaved changes (useful for
   * server-rendered state).
   */
  update<T extends object = any>(storeName: string | null | undefined, state: object): T {
    const entry = this._find(storeName);
    if (!entry) {
      fail(`Store '${storeName}' does not exist.`);
    }
    assertStoreState(entry.name, state);

    this.#reseed(entry, state);

    return entry.data;
  }

  /**
   * Replaces the store's data and calls the `reseeded` hook. Shared by `update()` and a
   * re-declared script.
   */
  #reseed(entry: StoreEntry, state: object) {
    this.#frameworkWrite(
      () => patchState(entry.data, state, 'replace'),
      () => this._hooks.reseeded?.(entry),
    );
  }

  /**
   * Applies a payload to the store as a JSON Merge Patch, firing the same
   * `rz:store:patch:*` events as a push or pull. With the `sync` plugin, patched keys
   * count as synced while omitted keys keep unsaved changes.
   *
   * @returns `false` if the store does not exist or a listener canceled the patch.
   */
  deposit(
    storeName: string | null | undefined,
    payload: object,
    options?: { response?: RouseResponse; operation?: 'fetch' | 'sse' },
  ): boolean {
    const entry = this._getStore(storeName);
    if (!entry) {
      return false;
    }

    const { data, name } = entry;
    const response = options?.response;
    const operation = options?.operation ?? 'fetch';
    // Only the `deposited` hook needs the copy, taken before listeners can mutate `payload`
    const received = this._hooks.deposited ? clone(payload) : payload;

    const beforeEvent = this._dispatchPatchEvent(
      entry,
      'rz:store:patch:before',
      { storeName: name, operation, data, payload },
      { cancelable: true },
    );

    if (beforeEvent.defaultPrevented) {
      return false;
    }

    const applied = beforeEvent.detail.payload as object;

    // Unlike a pull, there's no mid-flight guard
    this.#frameworkWrite(
      () => patchState(data, applied, 'merge'),
      () => this._hooks.deposited?.(entry, received, applied),
    );

    this._dispatchPatchEvent(entry, 'rz:store:patch', {
      storeName: name,
      operation,
      data,
      payload: applied,
      response,
    });

    return true;
  }

  /** Returns the reactive proxy for a store, or `undefined`. */
  get<T extends object = any>(storeName: string | null | undefined): T | undefined {
    return this._find(storeName)?.data;
  }

  /** Returns a deep-cloned, non-reactive copy of the store's data, or `undefined`. */
  snapshot<T = any>(storeName: string | null | undefined): T | undefined {
    const data = this._find(storeName)?.data;
    return data ? clone(data) : undefined;
  }

  /**
   * Drops a store and all of its manager state.
   *
   * Existing references to the proxy keep working but desync: edits through them
   * won't fire `edit` triggers, and an in-flight request won't apply its response.
   */
  remove(storeName: string | null | undefined) {
    const entry = this._find(storeName);
    if (!entry) {
      return;
    }

    // A running flush may still hold this entry, so clear its listeners too
    this._hooks.removed?.(entry);
    entry.stopSaving?.();
    entry.listeners = undefined;
    entry.touched = undefined;
    this.#pendingFlush.delete(entry);
    this.#stores.delete(entry.name);

    // Known limits: an `edit` trigger bound before removal never fires for a new store
    // of this name, and removing from the store's own `:before` listener still applies
    // that response.
  }

  /**
   * Stops every persisted store from saving. Called once by `app.destroy()`.
   *
   * @internal
   */
  _stopSaving() {
    this.#stores.forEach((entry) => entry.stopSaving?.());
  }
}
