/*
 * `lastGood` is what Rouse believes the server holds, so `commit()` and `update()` may
 * set it without a round trip. On the sync path it moves only by what reached the
 * server: a push's snapshot, then the response as the server sent it. Never copy
 * `data` into it there. On a 204 it would mark a mid-flight edit as saved and cancel
 * its follow-up push. After a pull it would mark unsaved edits in omitted keys as
 * saved. A deposit follows the same rule. Never patch it with the payload an
 * `rz:store:patch:before` listener returns: a key the listener rewrites or removes
 * must read dirty while the store and the server differ.
 *
 * Every dirty read, in HTML or JS, comes from `status.dirtyRoots` and `status.dirty`.
 * Don't give a JS read its own live comparison against `lastGood`.
 *
 * A pull never overwrites a root with unsaved edits: the data is the user's draft, and
 * only the baseline takes the server's value. Keep the whole-response skip for edits
 * made during a request as well. It also protects a deposit or `update()` that lands
 * mid-pull and reads clean.
 *
 * A failed push changes no data. Don't reintroduce an automatic rollback: rolling
 * back is the author's `revert()` from an `rz:push:error` listener.
 *
 * A new path that writes a response into an entry must check `_isRegistered`, and
 * every `rz:store:patch:*` dispatch goes through `StoreManager`.
 *
 * Sync state lives on the store's entry, typed here as `SyncEntry`. Core's
 * `StoreEntry` doesn't declare it, and only this plugin reads or writes it, through
 * the store hooks and the methods `install` assigns to `app.stores`.
 *
 * Conflict handling beyond the mid-flight guard is application policy, through
 * `rz:store:patch:before`. Don't add it here.
 */

import type { RouseApp } from '../../app';
import { err, fail, warn } from '../../core/diagnostics';
import type { LifecycleHandle } from '../../net/lifecycle';
import type { StoreEntry, StoreHooks, StoreManager } from '../../store';
import type { RequestError, ResolvedRequest, RouseResponse, VoidFn } from '../../types';
import { core } from '../core';
import { deepEqual } from './equal';
import type { StoreStatus, SyncPolicy, SyncRequest } from './types';

/** What a settled request hands back to `#request`. */
interface SendOutcome {
  result: RouseResponse;
  /** The push held while the request was in flight, if the request succeeded. */
  followUp?: VoidFn;
}

/** The request that owns a store while it's in flight. */
interface InFlight {
  /** The data the request started from. */
  snapshot: any;
}

/** Returns the nested slice at `path`, or the whole object when no path is given. */
function sliceAt(obj: any, path?: string) {
  return path ? core.getNestedVal(obj, path) : obj;
}

/**
 * Copies the fields of a request error that a store's status exposes. The status replaces
 * the copy whole and never mutates it.
 */
function storeError(error: RequestError | null): StoreStatus['error'] {
  return error && { code: error.code, message: error.message };
}

/**
 * Returns the roots a response patch can change: the keys of the payload as listeners
 * received it, and of the payload they returned.
 */
function patchedRoots(received: object, applied: object): Set<string> {
  return new Set([...Object.keys(received), ...Object.keys(applied)]);
}

/** Checks whether a payload can patch a store: any non-null object. */
function isPatch(value: unknown): value is object {
  return typeof value === 'object' && value !== null;
}

/** Returns `headers` without its `Content-Type`, matched in any case. */
function withoutContentType(
  headers: Record<string, string | null> | undefined,
): Record<string, string | null> {
  return Object.fromEntries(
    Object.entries(headers ?? {}).filter(([key]) => key.toLowerCase() !== 'content-type'),
  );
}

/** Returns the root a path-level write can change, or `undefined` for the whole store. */
function rootsFor(path?: string): string[] | undefined {
  return path ? [core.getPathRoot(path) as string] : undefined;
}

/** Reads the request options on a store's `<script data-rz-store>`. */
function readScript(el: Element): Partial<SyncPolicy> {
  const options: Partial<SyncPolicy> = core.readRequest(el);
  const headers = core.readHeaders(el);
  if (Object.keys(headers).length) {
    options.headers = headers;
  }
  return options;
}

/** Rejects a persisted store with an endpoint: both would claim its state on load. */
function failPersistUrl(storeName: string): never {
  fail(`Store '${storeName}' cannot combine 'persist' and 'url'.`);
}

/** A store entry with the sync state the `created` hook adds to it. */
export interface SyncEntry extends StoreEntry {
  status: StoreStatus;
  config?: SyncPolicy;
  lastGood?: any;
  /** The owning request, while it's in flight. A newer request replaces it. */
  inFlight?: InFlight;
  /** The push held while a request was in flight. A later one replaces it. */
  pendingPush?: VoidFn;
  /** Settles held `push()` calls once the store has nothing in flight and nothing left to send. */
  idle?: PromiseWithResolvers<void>;
}

const syncs = new WeakMap<StoreManager, StoreSync>();

/** Returns the store sync installed in `app`. Only code the plugin mounted calls it. */
export function syncFor(app: RouseApp): StoreSync {
  return syncs.get(app.stores)!;
}

/** One app's store sync: the hooks that track sync state, and the methods on `app.stores`. */
export class StoreSync {
  #app: RouseApp;
  #stores: StoreManager;

  constructor(app: RouseApp) {
    this.#app = app;
    this.#stores = app.stores;
    syncs.set(app.stores, this);
  }

  #find(storeName: string | null | undefined) {
    return this.#stores._find(storeName) as SyncEntry | undefined;
  }

  #getStore(storeName: string | null | undefined, action?: string) {
    return this.#stores._getStore(storeName, action) as SyncEntry | undefined;
  }

  /** Returns the store hooks that keep sync state current. */
  hooks(): StoreHooks {
    return {
      created: (stored, policy, persisted) => {
        const entry = stored as SyncEntry;
        if (persisted && policy?.url) {
          failPersistUrl(entry.name);
        }

        entry.status = core.reactive({
          syncing: false,
          error: null,
          lastSync: 0,
          dirty: false,
          dirtyRoots: {},
        });

        // Core passes a store script's endpoint as `policy.url`
        const options = entry.el ? { ...policy, ...readScript(entry.el) } : policy;
        if (options) {
          setConfig(entry, options);
        }
        updateLastGood(entry, entry.data);
      },
      redeclared: (stored, policy) => {
        const entry = stored as SyncEntry;
        // The script owns the endpoint, the headers, and every `rz-request` key. A key
        // the new script omits is cleared, including a value set through `config()`.
        const kept: Record<string, unknown> = { ...entry.config };
        ['headers', ...core.REQUEST_KEYS].forEach((key) => delete kept[key]);
        entry.config = { ...kept, url: policy.url ?? '', ...readScript(entry.el!) };
      },
      // The baseline is cloned from the patched data rather than the new state, so it
      // matches what the store holds after the write.
      reseeded: (entry) => updateLastGood(entry as SyncEntry, entry.data),
      patched: (entry, roots) => reconcileDirty(entry as SyncEntry, roots),
      deposited: (stored, received, applied) => {
        const entry = stored as SyncEntry;
        patchBaseline(entry, received);
        reconcileDirty(entry, patchedRoots(received, applied));
        entry.status.lastSync = Date.now();
      },
      // Reconciled before the edit listeners run, so a debounced push reads a current
      // dirty status from inside its own notification.
      edited: (entry, roots) => reconcileDirty(entry as SyncEntry, roots),
      removed: (stored) => {
        const entry = stored as SyncEntry;
        // A held `push()` would otherwise wait on a store that no longer exists, and a
        // follow-up would reach whatever store is registered under the name next.
        settleIdle(entry);
        entry.pendingPush = undefined;
      },
    };
  }

  /** Sends a push or pull and applies its outcome to the store. */
  async #request(
    storeName: string | null | undefined,
    operation: 'push' | 'pull',
    options: SyncRequest = {},
  ) {
    const entry = this.#getStore(storeName);
    if (!entry) {
      return;
    }

    const { data, config, name } = entry;
    const policy: Partial<SyncPolicy> = config ?? {};
    const { url: policyUrl, headers: policyHeaders, ...transport } = policy;

    const endpoint = options.url || policyUrl;

    if (!endpoint) {
      if (__DEV__) {
        warn(`Cannot ${operation} store '${name}': URL not configured.`);
      }
      return;
    }

    // Resolved before `:config` so listeners and interceptors see the URL that's sent.
    // An unparseable URL is recorded on `status.error` because `push()` and `pull()`
    // never reject. No request events fire for it.
    let url: string;
    try {
      url = core.resolveUrl(endpoint, this.#app.config.baseUrl).href;
    } catch (error: any) {
      err(`Store '${name}' ${operation} failed.`, error);
      entry.status.error = storeError({
        code: 'INTERNAL_ERROR',
        message: error.message || 'Internal error',
      });
      return;
    }

    // Prescribed because Rouse owns both ends: a push is a JSON Merge Patch (RFC 7396),
    // a pull has no body. The method and URL identify the sync, so no header repeats them.
    const method = operation === 'push' ? 'PATCH' : 'GET';
    const protocolHeaders: Record<string, string> =
      operation === 'push' ? { 'Content-Type': 'application/merge-patch+json' } : {};

    // An app-wide `Content-Type` is meant for fetches, so it can't relabel a push. A
    // store's `rz-headers` or the push options still can, for servers that parse only JSON.
    const appHeaders =
      operation === 'push'
        ? withoutContentType(this.#app.config.headers)
        : this.#app.config.headers;

    // Precedence (later wins): protocol defaults -> app config -> store policy ->
    // per-call options. Headers merge per key so one layer never drops another's keys.
    const requestOptions: ResolvedRequest = {
      credentials: this.#app.config.credentials,
      timeout: this.#app.config.timeout,
      ...transport,
      ...options,
      url,
      headers: {
        ...protocolHeaders,
        ...appHeaders,
        ...policyHeaders,
        ...options.headers,
      },
      method,
      triggerEl: options.triggerEl,
      // A key that matched another request's would let that request abort this push
      abortKey:
        operation === 'push'
          ? undefined
          : (options.abortKey ?? transport.abortKey ?? `pull_${name}`),
    };

    // The body is the snapshot, not the live store. Serializing the live store later
    // would include edits made after the snapshot, plus getter values. Listeners and
    // interceptors see a JSON string, and editing it sends data the baseline never
    // advances to.
    const snapshot = core.clone(data);

    if (operation === 'push') {
      requestOptions.body = JSON.stringify(snapshot);
    }

    // Request events fire from: trigger element -> store element -> `app.root`. A store
    // has a home element, unlike a bare fetch, which makes it a deliberate fallback.
    const storeEl = elementOf(entry);
    const firingEl = options.triggerEl ?? storeEl ?? this.#app.root;

    // With no trigger and no store element on the page (a JS store, or a removed
    // `<script>`), events fire from the app root. An unset indicator would default to
    // it and mark the whole app busy.
    if (!options.triggerEl && !storeEl && requestOptions.indicator === undefined) {
      requestOptions.indicator = null;
    }

    let outcome: SendOutcome | undefined;

    await core.runRequestLifecycle({
      el: firingEl,
      root: this.#app.root,
      prefix: operation === 'push' ? 'rz:push' : 'rz:pull',
      configDetail: { storeName: name, config: requestOptions },
      terminalDetail: (result) => ({ storeName: name, result }),
      run: async (handle) => {
        outcome = await this.#sendAndApply(
          entry,
          operation,
          requestOptions,
          snapshot,
          handle,
        );
        return outcome.result;
      },
    });

    if (!outcome) {
      return;
    }

    // Sent after `:end`, so listeners never see a follow-up start inside this request.
    // A store that matches the baseline again has nothing left to send. Compared live,
    // since the dirty status lags a microtask.
    if (outcome.followUp && isSliceDirty(entry)) {
      outcome.followUp();
    }

    // A follow-up that started a request has already set `syncing`, so the store is
    // still busy and held pushes keep waiting
    if (!entry.status.syncing) {
      settleIdle(entry);
    }
  }

  /**
   * Sends the request and applies the outcome: a failure goes to `status.error`, a success
   * reconciles the response. A superseded request leaves `syncing` to the newer one.
   * `snapshot` is the data as the request began, and a successful push makes it the baseline.
   */
  async #sendAndApply(
    entry: SyncEntry,
    operation: 'push' | 'pull',
    requestOptions: ResolvedRequest,
    snapshot: any,
    handle: LifecycleHandle,
  ): Promise<SendOutcome> {
    const { status } = entry;

    // A newer request replaces `entry.inFlight`, which is how this one knows it lost the store
    const flight: InFlight = { snapshot };
    entry.inFlight = flight;
    core.batch(() => {
      status.syncing = operation;
      status.error = null;
    });

    let succeeded = false;

    // `finally` sets `followUp` after `return` hands `outcome` back. The caller still
    // sees it because it's the same object.
    const outcome = {} as SendOutcome;
    const done = (result: RouseResponse) => Object.assign(outcome, { result });

    try {
      const result = await core.request(requestOptions, this.#app);
      handle.settle(result);

      // A superseded request must not touch the store: its snapshot is stale and its
      // error belongs to a request that no longer owns it. `finally` already leaves
      // `syncing` to the winner. Registration is checked here rather than in `remove()`,
      // so a removal from a `:config` or `:start` listener is caught too.
      if (entry.inFlight !== flight || !this.#stores._isRegistered(entry)) {
        return done(result);
      }

      if (result.error) {
        if (result.error.code !== 'CANCELED') {
          status.error = storeError(result.error);
        }
        return done(result);
      }

      this.#applyServerResponse(entry, operation, result, snapshot);
      succeeded = true;
      return done(result);
    } catch (error: any) {
      // Caught here to record the failure on the store's status. Settle by hand, since
      // the lifecycle's own catch never sees the error.
      err(`Store '${entry.name}' ${operation} failed.`, error);

      const fallback = core.errorResponse(requestOptions, {
        message: error.message || 'Internal error',
        code: 'INTERNAL_ERROR',
      });

      if (entry.inFlight === flight) {
        status.error = storeError(fallback.error);
      }

      handle.settle(fallback);
      return done(fallback);
    } finally {
      if (entry.inFlight === flight) {
        status.syncing = false;
        entry.inFlight = undefined;

        // The pending push is taken on any outcome, so a failure discards it rather
        // than leaving it for the next request to send
        const pending = entry.pendingPush;
        entry.pendingPush = undefined;
        if (succeeded) {
          outcome.followUp = pending;
        }
      }
    }
  }

  #applyServerResponse(
    entry: SyncEntry,
    operation: 'push' | 'pull',
    result: RouseResponse,
    snapshot: any,
  ) {
    const { name: storeName, data, status } = entry;

    // Request-scoped, not response-scoped: a 200 means the data reached the server,
    // so this stands even when the echo below is never applied (mid-flight skip, or
    // a listener cancelling `:before`).
    if (operation === 'push') {
      core.batch(() => {
        status.lastSync = Date.now();
        updateLastGood(entry, snapshot);
      });
    }

    // Copied before dispatch, since listeners can edit the payload in place
    const received = isPatch(result.data) ? core.clone(result.data) : {};

    const beforeEvent = this.#stores._dispatchPatchEvent(
      entry,
      'rz:store:patch:before',
      { storeName, operation, data, payload: result.data },
      { cancelable: true },
    );
    if (beforeEvent.defaultPrevented) {
      return;
    }

    // The whole `result.data`. Listeners may mutate it, as on the router's deposit path.
    const payload = beforeEvent.detail.payload;
    const hasBody = isPatch(payload);

    // Local state moved mid-flight, so keep the edit and skip the echo
    if (hasBody && !deepEqual(data, snapshot)) {
      this.#stores._dispatchPatchEvent(entry, 'rz:store:patch:skipped', {
        storeName,
        operation,
        localData: data,
        serverData: payload,
        response: result,
      });
      return;
    }

    core.batch(() => {
      // The baseline takes what the server sent, and the store takes what listeners
      // return. The baseline is patched first, so the data patch's `patched` hook sees
      // both sides.
      const applied = hasBody ? withoutUnsaved(entry, operation, payload) : {};
      const roots = patchedRoots(received, applied);
      if (roots.size) {
        patchBaseline(entry, received);
        this.#stores._withPatchGuard(
          entry,
          () => core.patchState(entry.data, applied, 'merge'),
          roots,
        );
      }

      if (operation === 'pull') {
        status.lastSync = Date.now();
      }
    });

    this.#stores._dispatchPatchEvent(entry, 'rz:store:patch', {
      storeName,
      operation,
      data,
      response: result,
      payload,
    });
  }

  /** Returns a non-reactive copy of `lastGood`. */
  baseline<T = any>(storeName: string | null | undefined): T | undefined {
    const lastGood = this.#find(storeName)?.lastGood;
    return lastGood ? core.clone(lastGood) : undefined;
  }

  /** Returns the store's reactive status, or `undefined`. */
  status(storeName: string | null | undefined): StoreStatus | undefined {
    return this.#find(storeName)?.status;
  }

  /**
   * Checks whether the store, or one root key, has unsaved changes. Reads the status,
   * which lags an edit by a microtask, so JS and HTML always agree.
   */
  isDirty(storeName: string | null | undefined, root?: string): boolean {
    const entry = this.#getStore(storeName);
    if (!entry) {
      return false;
    }
    if (!root) {
      return entry.status.dirty;
    }

    // A path is checked as its root, which can only over-report. That's safer than a
    // `false` that reads as no unsaved changes.
    const key = core.getPathRoot(root) as string;
    if (__DEV__ && key !== root) {
      warn(
        `Store '${storeName}': isDirty() takes a root key, not a path. Checking '${key}' for '${root}'.`,
      );
    }

    return entry.status.dirtyRoots[key] === true;
  }

  /** Patches the store's `SyncPolicy`. Warns if the store is missing. */
  config(storeName: string | null | undefined, config: Partial<SyncPolicy>) {
    const entry = this.#getStore(storeName, 'configure');
    if (!entry) {
      return;
    }
    if (entry.stopSaving && config.url) {
      failPersistUrl(entry.name);
    }

    setConfig(entry, config);
  }

  /**
   * Sends the store's data, waiting for a request already in flight. Never rejects.
   * A failure lands in `status.error`.
   */
  async push(storeName: string | null | undefined, options?: SyncRequest): Promise<void> {
    if (__DEV__ && options?.abortKey) {
      warn(
        `Store '${storeName}': abortKey is ignored on a push. A store sends one push at a time, so nothing can replace it. Cancel a push with 'signal'.`,
      );
    }

    return this.#push(storeName, options);
  }

  /**
   * Runs `push()` without the call-site warning, so a held push's follow-up doesn't
   * repeat it.
   */
  #push(storeName: string | null | undefined, options?: SyncRequest): Promise<void> {
    const entry = this.#find(storeName);

    if (entry?.status.syncing) {
      this.deferPush(storeName, () => this.#push(storeName, options));
      return whenIdle(entry);
    }
    return this.#request(storeName, 'push', options);
  }

  /**
   * Holds a push made while a request is in flight and sends it once that request
   * succeeds. Drops a push that adds nothing to what the server will then hold.
   * A later push replaces a held one.
   */
  deferPush(storeName: string | null | undefined, send: VoidFn): void {
    const entry = this.#find(storeName);
    const flight = entry?.inFlight;
    if (!entry || !flight) {
      return;
    }

    // Without this check, a double click would hold a second push, which would later
    // send edits made after that click.
    if (deepEqual(entry.data, expectedBaseline(entry, flight))) {
      return;
    }

    entry.pendingPush = send;
  }

  /** Pulls the store's data from the server, unless a push is in flight. */
  async pull(storeName: string | null | undefined, options?: SyncRequest): Promise<void> {
    if (this.status(storeName)?.syncing === 'push') {
      return;
    }
    return this.#request(storeName, 'pull', options);
  }

  /**
   * Restores the store, or the slice at `path`, to `lastGood`. Returns `true` if
   * anything changed.
   */
  revert(storeName: string | null | undefined, path?: string): boolean {
    const entry = this.#getStore(storeName, 'revert');
    if (!entry) {
      return false;
    }
    if (!isSliceDirty(entry, path)) {
      return false;
    }

    const value = core.clone(sliceAt(entry.lastGood, path));
    this.#stores._withPatchGuard(
      entry,
      () => {
        if (path) {
          core.setNestedVal(entry.data, path, value);
        } else {
          core.patchState(entry.data, value, 'replace');
        }
      },
      rootsFor(path),
    );
    return true;
  }

  /** Sets `lastGood` to the current data without a request, so nothing reads dirty. */
  commit(storeName: string | null | undefined) {
    const entry = this.#getStore(storeName, 'commit');
    if (!entry) {
      return;
    }

    updateLastGood(entry, entry.data);
  }
}

/**
 * Replaces the policy object, merging `headers` per key so setting one keeps the others,
 * such as a script's CSRF header. Nothing in it is reactive, so there's no `@name::config`.
 */
function setConfig(entry: SyncEntry, partial?: Partial<SyncPolicy>) {
  const config: SyncPolicy = { url: '', ...entry.config, ...partial };
  if (entry.config?.headers && partial?.headers) {
    config.headers = { ...entry.config.headers, ...partial.headers };
  }
  entry.config = config;
}

/**
 * Returns the store's element while it's on the page. A sync started from a detached
 * `<script data-rz-store>` treats the store as having no element.
 */
function elementOf(entry: SyncEntry): Element | undefined {
  return entry.el?.isConnected ? entry.el : undefined;
}

/** Advances `lastGood` to a copy of `source` and reconciles the dirty status. */
function updateLastGood(entry: SyncEntry, source: any) {
  entry.lastGood = core.clone(source);
  reconcileDirty(entry);
}

/**
 * Merges a payload into `lastGood` the way a response merges into the data. The
 * caller reconciles the payload's roots once both sides hold it.
 *
 * `payload` must be a copy nothing else holds. A baseline sharing an object or array
 * with the store would change with every edit through the proxy and never read dirty.
 */
function patchBaseline(entry: SyncEntry, payload: object) {
  // Pass the live data as the shape to keep getter keys out of the baseline. A nested
  // getter stored as data would read dirty forever.
  entry.lastGood ??= {};
  core.patchState(entry.lastGood, payload, 'merge', entry.data);
}

/**
 * Recomputes the dirty status against `lastGood`, as the only writer of
 * `status.dirtyRoots` and `status.dirty`. Without `roots`, walks every root in the
 * data, the baseline, or the current dirty set. A root deleted locally still reads
 * dirty, and a root the server deleted from both sides is cleared.
 */
function reconcileDirty(entry: SyncEntry, roots?: Iterable<string>) {
  const { data, status } = entry;
  const baseline = entry.lastGood ?? {};
  const keys =
    roots ??
    new Set([
      ...Object.keys(data),
      ...Object.keys(baseline),
      ...Object.keys(status.dirtyRoots),
    ]);

  core.batch(() => {
    for (const key of keys) {
      // Accessors and methods are absent from `lastGood` (clone strips them), so
      // comparing them would mark every getter permanently dirty. A key missing from
      // `data` is a deleted root and must still be compared.
      if (core.hasAccessor(data, key)) {
        continue;
      }

      if (deepEqual(data[key], baseline[key])) {
        delete status.dirtyRoots[key];
      } else {
        status.dirtyRoots[key] = true;
      }
    }

    status.dirty = Object.keys(status.dirtyRoots).length > 0;
  });
}

/** Checks whether the data at `path`, or the whole store, differs from `lastGood`. */
function isSliceDirty(entry: SyncEntry, path?: string): boolean {
  return !deepEqual(sliceAt(entry.data, path), sliceAt(entry.lastGood, path));
}

/**
 * Drops the roots with unsaved edits from a pull's payload, so the store keeps the
 * local values and the baseline still takes the server's. A push response applies
 * whole: its snapshot just became the baseline, so nothing reads dirty against it.
 */
function withoutUnsaved(entry: SyncEntry, operation: 'push' | 'pull', payload: object) {
  if (operation === 'push') {
    return payload;
  }
  return Object.fromEntries(
    Object.entries(payload).filter(([key]) => !isSliceDirty(entry, key)),
  );
}

/**
 * Returns a promise that settles once the store has nothing in flight and nothing
 * left to send.
 */
function whenIdle(entry: SyncEntry): Promise<void> {
  entry.idle ??= Promise.withResolvers<void>();
  return entry.idle.promise;
}

/** Settles held `push()` calls. */
function settleIdle(entry: SyncEntry) {
  entry.idle?.resolve();
  entry.idle = undefined;
}

/** Returns what the server will hold if the request in flight succeeds. */
function expectedBaseline(entry: SyncEntry, flight: InFlight) {
  // A pull saves nothing, so the server keeps what it had. Its snapshot would be
  // wrong here: an edit made before the pull is in it but not on the server.
  return entry.status.syncing === 'push' ? flight.snapshot : entry.lastGood;
}
