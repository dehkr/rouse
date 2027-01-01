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

import { BOUND_DIRECTIVES, MOUNTED_DIRECTIVES } from './directives';
import {
  attachApp,
  detachApp,
  registerBoundDirectives,
  teardownGlobalBindings,
} from './dom/binder';
import { on, type TriggerSource, triggerSources } from './dom/events';
import {
  addMountedSlug,
  flushMutations,
  mountApp,
  observeApp,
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
  RequestInterceptor,
  ResponseInterceptor,
  RouseFetch,
  ScopeSetup,
  MountedDirective,
  VoidFn,
} from './types';
import { bindToSignal } from './core/abort';
import { APP_ROOT_SELECTOR, type PlacePosition } from './core/constants';
import { fail, info, warn } from './core/diagnostics';
import { dispatchFrom } from './core/dispatch';
import { ScopeRegistry } from './core/scope-registry';
import { isPlainObject } from './core/serializable';
import { installPlugins, type RousePlugin, resolvePlugins } from './plugin-api';
import type { PersistOptions } from './reactivity/persist';
import { StoreManager, type StoreOptions } from './store';

/** Options for `rouse()`. */
export interface RouseConfig {
  /**
   * Element or selector where the app mounts. Defaults to `document.documentElement`. It
   * can't be inside another app's root, or contain one.
   */
  root?: string | HTMLElement;
  /**
   * Base for relative URLs in `rz-fetch`, `app.fetch()`, and the `sync` and `sse`
   * plugins. It works like a directory, and a URL with a leading slash replaces its path.
   */
  baseUrl?: string;
  /** Default headers for every request. A `null` value removes the header. */
  headers?: Record<string, string | null>;
  /** Credentials mode for every request. Defaults to `'same-origin'`. */
  credentials?: RequestCredentials;
  /** Default request timeout in milliseconds. `0` (the default) means no timeout. */
  timeout?: number;
  /** Plugins to install when the app is created. Throws if a plugin's version doesn't match core. */
  plugins?: readonly RousePlugin[];
}

/**
 * The options passed to `rouse()`, with defaults filled in, read from `app.config`.
 * `root` is the resolved element, the same one `app.root` returns.
 */
interface ResolvedConfig {
  root: HTMLElement;
  baseUrl: string;
  headers: Record<string, string | null>;
  // Left unset so fetch() applies its own default
  credentials?: RequestCredentials;
  timeout: number;
  /** The installed plugins, each listed once. */
  plugins: readonly RousePlugin[];
}

let bannerLogged = false;

/** Logs a one-time dev-build notice. Stripped from the minified build. */
function logBuildBanner() {
  if (bannerLogged) {
    return;
  }
  bannerLogged = true;
  info(`v${__VERSION__} development build.`);
}

registerBoundDirectives(BOUND_DIRECTIVES);

/**
 * Throws if `root` is inside another app's root, or contains one. Reads the attribute, not
 * the registry, so it also finds the apps of a second copy of Rouse.
 */
function assertNoOverlap(root: Element) {
  if (
    root.parentElement?.closest(APP_ROOT_SELECTOR) ||
    root.querySelector(APP_ROOT_SELECTOR)
  ) {
    fail(
      `Nested apps aren't supported. Make sure each app's root element is independent of the others.`,
    );
  }
}

/**
 * A Rouse application instance. It holds the root element, stores, registered scopes,
 * network interceptors, and the `fetch` and `on` helpers.
 *
 * Creating an app touches the DOM only to claim the root. No directives are read
 * until `start()`, so stores and scopes can be registered in any order first. An app
 * holds its root until `destroy()`. Until then, no other app can use that root, a root
 * inside it, or a root that contains it.
 */
export class RouseApp {
  /** The element the app owns. `app.on` listens on it by default. */
  public readonly root: HTMLElement;
  /** The options passed to `rouse()`, with defaults filled in. */
  public readonly config: Readonly<ResolvedConfig>;
  /** The app's stores, accessed and managed by name. */
  public readonly stores: StoreManager;
  /** @internal */
  public _registry: ScopeRegistry;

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
  public readonly fetch: RouseFetch;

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
  public readonly on: BoundOn;

  /**
   * Mounted directives mounted by this app, keyed by slug in mount order. Core
   * registers its own at creation; plugins add theirs at install.
   *
   * @internal
   */
  public _mountedDirectives = new Map<DirectiveSlug, MountedDirective>();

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
  #isReady = false;
  #destroyed = false;
  #abortController: AbortController;

  /**
   * Resolves the root, marks it with `data-rouse-app`, and wires the stores, scopes,
   * interceptors, and app-lifetime `AbortController`.
   *
   * @throws If the root cannot be found, already has an app attached, is inside another
   * app's root, or contains one.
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

    if (rootEl.matches(APP_ROOT_SELECTOR)) {
      fail('Root already has an app.');
    }
    assertNoOverlap(rootEl);

    this.root = rootEl;

    this.config = {
      root: rootEl,
      baseUrl: config.baseUrl ?? '',
      headers: config.headers ?? {},
      credentials: config.credentials,
      timeout: config.timeout ?? 0,
      plugins,
    };

    this._interceptors = {
      request: new Set(),
      response: new Set(),
      error: new Set(),
    };

    this.stores = new StoreManager(this);
    this._registry = new ScopeRegistry();
    MOUNTED_DIRECTIVES.forEach((directive) => this._addMountedDirective(directive));

    attachApp(this.root, this);

    this.fetch = this.#fetch.bind(this);

    // Created before `start()` so `app.on()` can bind early; aborted in `destroy()`.
    this.#abortController = new AbortController();

    this.on = (...args: any[]): VoidFn => {
      // With no target, `args[0]` is a string or plain-object trigger descriptor. The
      // `isPlainObject` check lets a null from a missed `querySelector` reach the
      // TypeError below.
      const implied = typeof args[0] === 'string' || isPlainObject(args[0]);
      const target = implied ? this.root : args[0];
      const event = implied ? args[0] : args[1];
      const callback = implied ? args[1] : args[2];
      const options: ListenerOptions = (implied ? args[2] : args[3]) ?? {};

      // Duck-typed, since `instanceof EventTarget` rejects cross-frame windows.
      // Checked here to give a bad target a clear message.
      if (typeof target?.addEventListener !== 'function') {
        fail('app.on: target must be an EventTarget.', TypeError);
      }

      const signal = this._bindSignal(options.signal);

      return on(target, event, callback, { ...options, signal }, this);
    };

    // Last, so a plugin extends a fully wired app
    installPlugins(this, plugins);
  }

  /** `true` once `rz:app:ready` has fired. */
  get isReady(): boolean {
    return this.#isReady;
  }

  /**
   * Registers a scope setup function by name for `data-rz-scope`.
   *
   * An element is wired when it's scanned. One scanned before its name is registered
   * is skipped with a warning and not picked up later.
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
   * Creates a named store, shared across the app, and returns its reactive data.
   *
   * Read it as `@name` in directives. Getters are cached, so keep them pure. With the
   * `sync` plugin, `config.url` sets the endpoint for push and pull.
   *
   * @throws If the name is taken, `data` isn't a plain object, or `config` is invalid.
   *
   * @example
   * const cart = app.store('cart', {
   *   items: [],
   *   get count() { return this.items.length; },
   * });
   * cart.items.push(item);
   */
  store<T extends object>(name: string, data: T, config?: StoreOptions & PersistOptions) {
    return this.stores._create<T>(name, data, config);
  }

  /**
   * Places an HTML string into the page, as `rz-place` does.
   *
   * A selector updates every match within `app.root`, including the root. The HTML isn't
   * sanitized.
   *
   * @param position - Where the HTML goes relative to the target. `innerHTML` replaces the
   * target's content.
   *
   * @returns `true` if anything was placed.
   *
   * @example
   * app.place('#feed', 'beforeend', html);
   */
  place(target: Element | string, position: PlacePosition, content: string): boolean {
    return placeContent(this, target, position, content);
  }

  /**
   * Registers a function that runs on every fetch, push, and pull, in registration order.
   *
   * A `request` or `error` interceptor may edit its argument in place and return
   * nothing. A `response` interceptor must return a value, or `data` becomes
   * `undefined`. Pass `signal: term` inside a scope, or the interceptor lasts as long
   * as the app.
   *
   * @returns A function that removes the interceptor.
   *
   * @example
   * app.interceptor('request', (config) => {
   *   config.headers.Authorization = `Bearer ${token}`;
   * });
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
    set.add(entry);

    return bindToSignal(signal, () => set.delete(entry));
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
   * starts observing DOM mutations. Each scope's setup and `connect()` run before this
   * returns, so register stores, scopes, and interceptors first.
   *
   * Fires `rz:app:start` before scanning, and `rz:app:ready` on the next animation frame
   * once `isReady` is true. Subsequent calls or calls after `destroy()` warn and do
   * nothing.
   *
   * @throws If the root was moved inside another app's root since the app was created, or
   * now contains one. The app can start once they no longer overlap.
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

    // The constructor checked too, but either root can have moved since
    assertNoOverlap(this.root);

    this.#hasStarted = true;

    dispatchFrom(this.root, this.root, 'rz:app:start', { app: this });

    // Check after the flush. A listener for the event can destroy the app, and so can
    // another app's teardown hook that the flush runs.
    flushMutations();
    if (this.#destroyed) {
      return;
    }

    // Observe before mounting so DOM added by scope setups is still scanned
    observeApp(this);

    mountApp(this);

    requestAnimationFrame(() => {
      if (this.#destroyed) {
        return;
      }
      this.#isReady = true;
      dispatchFrom(this.root, this.root, 'rz:app:ready', { app: this });
    });
  }

  /**
   * Registers a mounted directive on this app and adds its slug to the scan selector.
   *
   * @internal
   */
  _addMountedDirective(directive: MountedDirective): void {
    this._mountedDirectives.set(directive.slug, directive);
    addMountedSlug(directive.slug);
  }

  /**
   * Combines the app's abort signal with an optional caller signal.
   *
   * @internal
   */
  _bindSignal(signal?: AbortSignal | null): AbortSignal {
    const appSignal = this.#abortController.signal;
    return signal ? AbortSignal.any([appSignal, signal]) : appSignal;
  }

  /**
   * Stops DOM observation, unmounts scopes, unbinds directives, and fires
   * `rz:app:destroy`. Then releases the root, removes `app.on` listeners, cancels
   * in-flight requests, and closes streams.
   *
   * Final and irreversible: `start()` cannot run again. An app that never started is
   * released the same way, but doesn't fire `rz:app:destroy`. Subsequent calls do nothing.
   */
  destroy() {
    if (this.#destroyed) {
      return;
    }
    this.#destroyed = true;

    if (this.#hasStarted) {
      unobserveApp(this);
      unmountSubtree(this.root);
      teardownGlobalBindings(this.root);
    }

    this.stores._stopSaving();

    if (this.#hasStarted) {
      dispatchFrom(this.root, this.root, 'rz:app:destroy', { app: this });
    }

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
