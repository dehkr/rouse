/*
 * Every scan or bind site must resolve its element through `getApp(el, this)`. It's
 * the only thing keeping a parent app from binding a nested app's elements.
 *
 * A listener on `app.root` hears a nested app's events too, since they bubble. A new
 * root-level listener that acts on Rouse events must skip any event whose target
 * `getApp` doesn't resolve to its app, as the payload routers do, or it handles a
 * nested app's payload twice.
 *
 * Don't make `start()` automatic. There's no moment when registration is known to be
 * finished, and an interceptor registered after the first scan would miss requests
 * that scan fires, such as `data-rz-fetch="ready"`.
 */
import { BOUND_DIRECTIVES, STANDALONE_DIRECTIVES } from './directives';
import {
  appAt,
  attachApp,
  detachApp,
  registerBoundDirectives,
  teardownGlobalBindings,
} from './dom/binder';
import { on, type TriggerSource, triggerSources } from './dom/events';
import {
  addStandaloneSlug,
  flushMutations,
  mountSubtree,
  observeApp,
  releaseSubtree,
  unmountSubtree,
  unobserveApp,
} from './dom/observer';
import { placeContent } from './dom/placer';
import { runFetch } from './net/fetch-engine';
import type {
  BoundOn,
  DirectiveSlug,
  ErrorInterceptor,
  FetchRequest,
  InterceptorOptions,
  InterceptorPhase,
  ListenerOptions,
  PlaceOptions,
  RequestInterceptor,
  ResponseInterceptor,
  RouseFetch,
  ScopeSetup,
  StandaloneDirective,
  TriggerDef,
  VoidFn,
} from './types';
import { APP_ROOT_SELECTOR } from './core/constants';
import { fail, info, warn } from './core/diagnostics';
import { dispatchFrom } from './core/dispatch';
import { parseTriggers } from './core/parser';
import { ScopeRegistry } from './core/scope-registry';
import { isPlainObject } from './core/serializable';
import { installPlugins, type RousePlugin, resolvePlugins } from './plugin-api';
import type { PersistOptions } from './reactivity/persist';
import { StoreManager, type StoreOptions } from './store';

export interface RouseConfig {
  /** Element or selector where the app mounts. Defaults to `document.documentElement`. */
  root?: string | HTMLElement;
  /**
   * Prepended to relative URLs in `rz-fetch`, `app.fetch()`, and the `sync` and `sse`
   * plugins.
   */
  baseUrl?: string;
  /**
   * Default headers applied to every request. Merged with per-request and
   * directive-level headers; a `null` value removes the header.
   */
  headers?: Record<string, string | null>;
  /** Credentials mode for every request. Defaults to `'same-origin'`. */
  credentials?: RequestCredentials;
  /**
   * Abort every request after this many milliseconds. A per-request `timeout` overrides
   * it; `0` (the default) means no deadline.
   */
  timeout?: number;
  /** Default scope activation strategy. Overridden by `rz-wake`. */
  wake?: string;
  /**
   * Optional plugins to install when the app is created (such as `sync` from `rousejs/sync`).
   * Throws if a plugin's version doesn't match core.
   */
  plugins?: readonly RousePlugin[];
}

/**
 * The options passed to `rouse()`, with defaults filled in, read from `app.config`.
 * `root` is the resolved element, the same one `app.root` returns.
 */
interface ResolvedConfig {
  // Every `RouseConfig` key has a field here, so `app.config` lists every option.
  // Keep `root` even though `app.root` returns the same element.
  root: HTMLElement;
  baseUrl: string;
  headers: Record<string, string | null>;
  // Left unset so fetch() applies its own default
  credentials?: RequestCredentials;
  timeout: number;
  wake: string;
  /** The installed plugins, each listed once. */
  plugins: readonly RousePlugin[];
}

let bannerLogged = false;

/** One-time dev-build notice. Message and latch are both stripped from the min build. */
function logBuildBanner() {
  if (bannerLogged) {
    return;
  }
  bannerLogged = true;
  info(`v${__VERSION__} development build.`);
}

registerBoundDirectives(BOUND_DIRECTIVES);

/**
 * A Rouse application instance. Holds the root element, the stores, the
 * registered scopes, the network interceptors, and the `fetch` and `on` helpers.
 *
 * Creating an app touches the DOM only to claim the root; no directives are read
 * until `start()`, so stores and scopes can be registered in any order first.
 * A root hosts one app at a time, and the constructor throws rather than attach
 * a second.
 *
 * @example
 * const app = rouse({ root: '#app', baseUrl: '/api' });
 * app.store('cart', { items: [] });
 * app.scope('counter', counter);
 * app.start();
 */
export class RouseApp {
  public readonly root: HTMLElement;
  public readonly config: Readonly<ResolvedConfig>;
  public stores: StoreManager;
  /** @internal */
  public _registry: ScopeRegistry;
  /**
   * The `wake` config, parsed once. A scope without `rz-wake` waits on these.
   *
   * @internal
   */
  public readonly _wakeTriggers: TriggerDef[];
  public isReady: boolean;

  /**
   * Makes a network request using the app's configuration. Registered interceptors,
   * default headers, and credentials all apply, and a relative URL is resolved against
   * the configured `baseUrl`. Inside a scope, pass `signal: term` to abort the request
   * when the scope is destroyed.
   *
   * @example
   * const { data, error } = await app.fetch('/api/user');
   * const { data } = await app.fetch('/api/search', { signal: term });
   */
  public fetch: RouseFetch;

  /**
   * Adds an event listener that is auto-removed when the app is destroyed. Listens
   * on `app.root` unless an `EventTarget` is passed first. Inside a scope, pass the
   * host and `signal: term` to listen on the scope's element until it is destroyed.
   *
   * @returns A teardown closure that removes the listener early.
   *
   * @example
   * app.on('click', onClick, { debounce: 300 });
   * app.on(window, 'online', sync);
   * app.on({ interval: '30s' }, refresh);
   * app.on(host, 'input', search, { signal: term });
   */
  public on: BoundOn;

  /**
   * Standalone directives mounted by this app, keyed by slug in mount order. Core
   * registers its own at creation; plugins add theirs at install.
   *
   * @internal
   */
  public _standaloneDirectives = new Map<DirectiveSlug, StandaloneDirective>();

  /**
   * Trigger sources recognized by this app, keyed by name. Core registers its own at
   * creation; plugins add theirs at install.
   *
   * @internal
   */
  public _triggerSources = new Map<string, TriggerSource>(Object.entries(triggerSources));

  /** @internal */
  public _interceptors: {
    request: Set<RequestInterceptor>;
    response: Set<ResponseInterceptor>;
    error: Set<ErrorInterceptor>;
  };

  #hasStarted = false;
  #destroyed = false;
  #abortController: AbortController;

  /**
   * Resolves the root, marks it with `data-rouse-app`, and wires the stores, scopes,
   * interceptors, and app-lifetime `AbortController`.
   *
   * @throws If the root cannot be found, or already has an app attached.
   */
  constructor(config: RouseConfig = {}) {
    if (__DEV__) {
      logBuildBanner();
    }

    // Resolve before claiming root so a mismatched plugin leaves it free to retry
    const plugins = resolvePlugins(config.plugins);

    const rootEl =
      typeof config.root === 'string'
        ? (document.querySelector(config.root) as HTMLElement)
        : (config.root ?? document.documentElement);

    if (!rootEl) {
      fail('Root element not found.');
    }

    if (appAt(rootEl)) {
      fail('Root already has an app.');
    }

    this.root = rootEl;

    this.config = {
      root: rootEl,
      baseUrl: config.baseUrl ?? '',
      headers: config.headers ?? {},
      credentials: config.credentials,
      timeout: config.timeout ?? 0,
      wake: config.wake?.trim() || 'ready',
      plugins,
    };

    // Malformed `wake` warns once here and falls back to `'ready'`
    const wake = parseTriggers(this.config.wake);
    this._wakeTriggers = wake.length ? wake : [{ event: 'ready', options: {} }];

    this._interceptors = {
      request: new Set(),
      response: new Set(),
      error: new Set(),
    };

    this.stores = new StoreManager(this);
    this._registry = new ScopeRegistry();
    STANDALONE_DIRECTIVES.forEach((directive) => this._addStandaloneDirective(directive));
    this.isReady = false;

    // Release any enclosing app's bindings before marking root, while `getApp` still
    // resolves these elements to the parent.
    const parentRoot = rootEl.parentElement?.closest<HTMLElement>(APP_ROOT_SELECTOR);
    const parent = parentRoot ? appAt(parentRoot) : undefined;
    if (parent && parent.#hasStarted) {
      flushMutations();
      releaseSubtree(rootEl, parent);
    }

    attachApp(this.root, this);

    this.fetch = this.#fetch.bind(this);

    // Created before start() so app.on() can bind early; aborted in destroy().
    this.#abortController = new AbortController();

    this.on = (...args: any[]): VoidFn => {
      // When target is omitted, `args[0]` is a string or plain-object trigger descriptor.
      // Checking `isPlainObject` keeps a missed `querySelector` null hitting the TypeError below.
      const implied = typeof args[0] === 'string' || isPlainObject(args[0]);
      const target = implied ? this.root : args[0];
      const event = implied ? args[0] : args[1];
      const callback = implied ? args[1] : args[2];
      const options: ListenerOptions = (implied ? args[2] : args[3]) ?? {};

      // Duck-typed because `instanceof EventTarget` rejects cross-realm windows, and
      // checking early avoids an internal TypeError on `querySelector` null.
      if (typeof target?.addEventListener !== 'function') {
        fail('app.on: target must be an EventTarget.', TypeError);
      }

      const signal = this._bindSignal(options.signal);

      return on(target, event, callback, { ...options, signal }, this);
    };

    // Last, so a plugin extends a fully wired app
    installPlugins(this, plugins);
  }

  /**
   * Registers a scope setup function by name for `data-rz-scope`.
   *
   * Elements are wired as scanned, so names not registered before `start()` are
   * skipped with a warning rather than picked up later.
   *
   * @param name - Unique name, referenced by `rz-scope`.
   * @param setup - The setup function.
   * @returns The app instance for chaining.
   * @throws If `setup` is not a function.
   *
   * @example
   * app.scope('counter', ({ host, app }) => { ... });
   */
  scope<E extends Element = HTMLElement>(name: string, setup: ScopeSetup<E>): this {
    if (typeof setup !== 'function') {
      fail(`Scope '${name}' must be a setup function.`);
    }

    this._registry.register(name, setup);

    return this;
  }

  /**
   * Creates a reactive store and returns its data proxy.
   *
   * A store is one flat object. Data, getters, and methods live side by side.
   * Getters are cached as computeds bound to the proxy and must stay pure. Work
   * that needs cleanup belongs in a scope instead. Snapshots and incoming data touch
   * only plain, JSON-serializable data, never methods or getters.
   *
   * **Sync:** with the `sync` plugin installed, `config` also takes the store's
   * endpoint (`url`) and request options, and the store syncs with that endpoint as a
   * whole.
   *
   * **Persistence:** pass `persist` and `persistKey` to keep the data in the browser
   * across page loads.
   * - The saved copy is restored on creation.
   * - Every change saves the data fields as JSON.
   * - Saving stops on `stores.remove()` and `destroy()`. The saved copy stays in storage.
   *
   * @template T - Shape of the store's data, getters, and methods.
   * @param name - Unique name. Referenced as `@name` in directives.
   * @param data - Initial state, made reactive.
   * @param config - `persist` (`'local'` or `'session'`) with a `persistKey` used
   *   verbatim as the storage key. The `sync` plugin adds `url` and request options.
   * @returns The store's reactive proxy.
   * @throws If a store of this name already exists, or if `persist` is not `'local'` or
   *   `'session'` with a `persistKey`. With sync, also if `persist` is combined with
   *   `url`.
   *
   * @example
   * const cart = app.store('cart', {
   *   items: [],
   *   get total() {
   *     return this.items.reduce((sum, item) => sum + item.price, 0);
   *   },
   *   clear() {
   *     this.items = [];
   *   },
   * });
   *
   * cart.items.push(item);
   *
   * @example
   * app.store('prefs', { theme: 'light' }, { persist: 'local', persistKey: 'prefs' });
   *
   * @example
   * // With the sync plugin: rouse({ plugins: [sync] })
   * app.store('user', { name: '' }, { url: '/api/user' });
   */
  store<T extends object>(name: string, data: T, config?: StoreOptions & PersistOptions) {
    return this.stores._create<T>(name, data, config);
  }

  /**
   * Places an HTML string into the page (programmatic counterpart to `rz-place`).
   * Selectors match within `app.root`, including the root itself, and update every match.
   *
   * Position defaults to `'innerHTML'`. `'outerHTML'` replaces the target, `'delete'`
   * removes it (pass `''` as content), and positions like `'beforeend'` insert relative
   * to it. Each placement fires `rz:dom:place:before` (cancelable, mutable) and `rz:dom:place`.
   *
   * @returns `true` if at least one element was updated, `false` if nothing matched or every placement was canceled.
   *
   * @example
   * app.place('#feed', html, { position: 'beforeend' });
   * app.place(el, html);
   * app.place('#item-4', '', { position: 'delete' });
   */
  place(target: Element | string, content: string, options?: PlaceOptions): boolean {
    return placeContent(this, target, content, options);
  }

  /**
   * Registers a network interceptor. Interceptors run in FIFO order and are `await`ed
   * sequentially. Pass `signal: term` inside a scope to remove it on teardown.
   *
   * Request interceptors can mutate `config` in place or return fields to merge
   * (omitted fields are kept; set a field to `undefined` to remove it).
   *
   * Error interceptors can retry by returning `request.resend()` from the third argument;
   * `request.signal` aborts if the request is canceled so backoff delays can stop early.
   *
   * @returns A teardown closure that unregisters the interceptor.
   *
   * @example
   * const remove = app.interceptor('request', (config) => {
   *   config.headers = { ...config.headers, Authorization: `Bearer ${token}` };
   *   return config;
   * });
   * remove();
   *
   * app.interceptor('request', addScopeHeader, { signal: term });
   */
  interceptor(
    phase: 'request',
    fn: RequestInterceptor,
    options?: InterceptorOptions,
  ): VoidFn;
  interceptor(
    phase: 'response',
    fn: ResponseInterceptor,
    options?: InterceptorOptions,
  ): VoidFn;
  interceptor(phase: 'error', fn: ErrorInterceptor, options?: InterceptorOptions): VoidFn;
  interceptor(
    phase: InterceptorPhase,
    fn: any,
    { signal }: InterceptorOptions = {},
  ): VoidFn {
    const set = this._interceptors[phase];
    if (!set) {
      fail(`Unknown interceptor phase '${phase}'.`);
    }
    if (typeof fn !== 'function') {
      fail('Interceptor must be a function.');
    }

    if (!signal) {
      set.add(fn);
      return () => set.delete(fn);
    }

    // An aborted signal never fires `abort` again, so registering would leak
    if (signal.aborted) {
      return () => {};
    }

    // Wrap per call so two registrations of the same function get distinct Set entries
    // and tear down independently.
    const entry = (...args: any[]) => fn(...args);
    const remove = () => set.delete(entry);
    set.add(entry);
    signal.addEventListener('abort', remove, { once: true });

    return () => {
      signal.removeEventListener('abort', remove);
      remove();
    };
  }

  /**
   * Runs a fetch request. Without `options.triggerEl`, nothing is read from the DOM and
   * `rz:fetch:*` events fire from `app.root`.
   */
  async #fetch(url: string, options: FetchRequest = {}) {
    return runFetch(this, { ...options, url });
  }

  /**
   * Scans markup under `root`, creates stores, mounts scopes, binds directives, and
   * starts observing DOM mutations.
   *
   * Fires `rz:app:start` before scanning, and `rz:app:ready` on the next animation frame
   * once `isReady` is true. Subsequent calls or calls after `destroy()` warn and do nothing.
   *
   * @example
   * document.addEventListener('DOMContentLoaded', () => app.start());
   */
  start() {
    if (this.#destroyed) {
      if (__DEV__) {
        warn(
          `'start()' called on a destroyed app. Ignoring. Create a new instance instead.`,
        );
      }
      return;
    }
    if (this.#hasStarted) {
      if (__DEV__) {
        warn(`'start()' called multiple times. Ignoring.`);
      }
      return;
    }

    this.#hasStarted = true;

    dispatchFrom(this.root, this.root, 'rz:app:start', { app: this });

    // Observe before mounting so DOM added by scope setups is still scanned
    observeApp(this);

    mountSubtree(this.root, this);

    requestAnimationFrame(() => {
      if (this.#destroyed) {
        return;
      }
      this.isReady = true;
      dispatchFrom(this.root, this.root, 'rz:app:ready', { app: this });
    });
  }

  /**
   * Registers a standalone directive on this app and adds its slug to the teardown selector.
   *
   * @internal
   */
  _addStandaloneDirective(directive: StandaloneDirective): void {
    this._standaloneDirectives.set(directive.slug, directive);
    addStandaloneSlug(directive.slug);
  }

  /**
   * Combines the app's abort signal with an optional caller signal.
   *
   * @internal
   */
  _bindSignal(signal?: AbortSignal): AbortSignal {
    const appSignal = this.#abortController.signal;
    return signal ? AbortSignal.any([appSignal, signal]) : appSignal;
  }

  /**
   * Stops DOM observation, unmounts scopes, unbinds directives, fires `rz:app:destroy`,
   * and aborts the app's signal.
   *
   * Final and irreversible: aborts `app.on` listeners and in-flight requests, and
   * `start()` cannot run again. No-ops if never started or already destroyed.
   */
  destroy() {
    if (!this.#hasStarted || this.#destroyed) {
      return;
    }
    this.#destroyed = true;

    unobserveApp(this);

    unmountSubtree(this.root);
    teardownGlobalBindings(this.root);
    this.stores._stopSaving();

    dispatchFrom(this.root, this.root, 'rz:app:destroy', { app: this });

    // Release after the destroy event so app.on('rz:app:destroy') fires and
    // getApp(e.target) still resolves.
    detachApp(this.root);
    this.#abortController.abort();
  }
}

/**
 * Creates a Rouse app instance (equivalent to `new RouseApp(config)`).
 *
 * @param config - App-wide configuration, fixed once the app exists.
 * @returns A new app, ready for stores and scopes and waiting on `start()`.
 *
 * @example
 * const app = rouse({ root: '#app' });
 * app.scope('counter', counter);
 * app.start();
 */
export function rouse(config: RouseConfig = {}): RouseApp {
  return new RouseApp(config);
}
