export declare function signal<T>(): {
  (): T | undefined;
  (value: T | undefined): void;
};
export declare function signal<T>(initialValue: T): {
  (): T;
  (value: T): void;
};
export declare function computed<T>(getter: (previousValue?: T) => T): () => T;
/** Valid DOM placement positions. */
declare const PLACE_POSITIONS: readonly ["innerHTML", "outerHTML", "beforebegin", "afterbegin", "beforeend", "afterend", "delete"];
/** Valid DOM placement position. */
type PlacePosition = (typeof PLACE_POSITIONS)[number];
/** Web Storage targets accepted by `persist`. */
declare const PERSIST_STORAGES: readonly ["local", "session"];
/** Valid `persist` storage target. */
type PersistStorage = (typeof PERSIST_STORAGES)[number];
/** Modifiers naming a host for the listener other than the element itself. */
declare const LISTEN_TARGETS: readonly ["window", "document", "root"];
type ListenTarget = (typeof LISTEN_TARGETS)[number];
/** Detail for `rz:app:start`, `rz:app:ready`, and `rz:app:destroy`. */
interface AppEventDetail {
  /** The app instance the event fired from. */
  app: RouseApp;
}
/** Detail for `rz:scope:connect` and `rz:scope:disconnect`. */
interface ScopeLifecycleDetail {
  /** The scope's host element. Identifies the scope when the event fires from the app root. */
  host: HTMLElement;
  /**
   * Object returned by the scope setup function. On `rz:scope:disconnect`, use it for
   * identification only since the scope is tearing down.
   */
  instance: Scope;
}
/** Detail for `rz:fetch:config`. */
interface FetchConfigDetail {
  /**
   * Request config shared with interceptors and the response. Listeners on `rz:fetch:config` can
   * mutate fields (including `url` and `method`) in place; reassigning `config` has no effect.
   */
  config: ResolvedRequest;
}
/** Detail for `rz:fetch:start`, `rz:fetch:abort`, and `rz:fetch:end`. */
interface FetchRequestDetail {
  /** Read-only request config. Mutate requests in `rz:fetch:config` or a request interceptor instead. */
  config: ReadonlyRequest;
}
/** Detail for `rz:fetch:success`: the full response object. */
type FetchSuccessDetail = RouseResponse;
/** Detail for `rz:fetch:error`: the full response object. */
type FetchErrorDetail = RouseResponse;
/** Detail for `rz:push:config` and `rz:pull:config`. */
interface PushPullConfigDetail {
  /** Name of the store being synced. */
  storeName: string;
  /**
   * Request config shared with interceptors and the response. Listeners on `:config`
   * can mutate fields (including `url`) in place; reassigning `config` has no effect.
   */
  config: ResolvedRequest;
}
/** Detail for `rz:push` and `rz:pull` `:start`, `:abort`, and `:end`. */
interface PushPullRequestDetail {
  /** Name of the store being synced. */
  storeName: string;
  /** Read-only request config. Mutate requests in `:config` or a request interceptor instead. */
  config: ReadonlyRequest;
}
/** A stream's resolved connection config, carried on every `rz:sse:*` detail. */
interface SseConnectionConfig {
  /** The stream endpoint. */
  url: string;
  /** Whether the connection sends credentials cross-origin. */
  withCredentials: boolean;
  /** The element that declared the stream. Unset for `app.sse` without `triggerEl`. */
  triggerEl?: Element;
}
/**
 * Why an element or `app.sse` call stopped receiving a stream.
 *
 * - `'teardown'`: the element left the DOM, the app was destroyed, or `signal` aborted.
 * - `'released'`: an `rz-close` trigger fired, or the `app.sse` closer was called.
 * - `'canceled'`: a listener prevented `rz:sse:error`, suppressing the reconnect.
 * - `'failed'`: the server rejected the connection (non-200 or wrong content type).
 */
type SseCloseReason = 'teardown' | 'released' | 'canceled' | 'failed';
/** Detail for `rz:sse:open`. */
interface SseConnectionDetail {
  /** The stream's connection config. */
  config: SseConnectionConfig;
}
/** Detail for `rz:sse:close`. */
interface SseCloseDetail extends SseConnectionDetail {
  /** What ended the stream. */
  reason: SseCloseReason;
}
/**
 * Detail for `rz:sse:config` (cancelable; fires before a stream is opened or joined).
 * Listeners can mutate `config` in place; reassigning it has no effect.
 */
interface SseConfigDetail extends SseConnectionDetail {}
/** Detail for `rz:sse:message`. */
interface SseMessageDetail<T = unknown> extends SseConnectionDetail {
  /** The server's event name, or `'message'` for an unnamed event. */
  event: string;
  /** The message body, parsed as JSON when it parses to an object or array. */
  data: T;
  /** The unparsed `data:` field, as sent. */
  raw: string;
  /** The server's `id:` field, or an empty string when absent. */
  lastEventId: string;
}
/**
 * Detail for `rz:sse:error` (cancelable). Calling `preventDefault()` stops the browser
 * from reconnecting and closes the stream.
 */
interface SseErrorDetail extends SseConnectionDetail {
  /** Consecutive failed attempts, reset to zero on every successful `rz:sse:open`. */
  attempt: number;
}
/**
 * Detail for `rz:push`/`rz:pull` `:success` and `:error`: the full response, plus the
 * store name.
 */
interface PushPullResultDetail {
  /** Name of the store being synced. */
  storeName: string;
  /** The full response object that settled the request. */
  result: RouseResponse;
}
/** Shared fields present on every `rz:store:patch:*` event detail. */
interface BaseStorePatch {
  /** Name of the store being patched. */
  storeName: string;
  /** What produced the payload. `app.stores.deposit()` reports `'fetch'` unless told otherwise. */
  operation: 'push' | 'pull' | 'fetch' | 'sse';
}
/** Detail for `rz:store:patch`. */
interface StorePatchDetail extends BaseStorePatch {
  /** The store's local data after the successful patch. */
  data: any;
  /** The response that drove the patch. */
  response?: RouseResponse;
  /** The server payload applied to the store, when provided. */
  payload?: any;
}
/** Detail for `rz:store:patch:before`. */
interface StorePatchBeforeDetail extends BaseStorePatch {
  /** The store's current local data, about to be patched. */
  data: any;
  /** The server payload about to be applied, when provided. */
  payload?: any;
}
/** Detail for `rz:store:patch:skipped`. */
interface StorePatchSkippedDetail extends BaseStorePatch {
  /** The store's local data, with the unsaved edits that were kept. */
  localData: any;
  /** The server payload that was not applied. */
  serverData: any;
  /** The response carrying the server data. */
  response: RouseResponse;
}
/** Detail for `rz:dom:place:before` and `rz:dom:place`. */
interface DomPlaceDetail {
  /** The element being mutated. */
  target: Element;
  /** Where the payload was placed relative to `target`. */
  position: PlacePosition;
  /** The HTML string to insert. Mutable by `rz:dom:place:before` listeners. */
  payload: string;
  /** What produced the placement: a fetch response, a stream message, or a programmatic `place()` call. */
  source: 'fetch' | 'sse' | 'programmatic';
}
/** Options for `app.place()`. */
interface PlaceOptions {
  /** Where the content goes relative to the target. Defaults to `innerHTML`. */
  position?: PlacePosition;
}
/** Maps every lifecycle event name to the shape of `event.detail`. */
interface LifecycleEventMap {
  /** Fires when the app starts, before the initial directive scan. */
  'rz:app:start': AppEventDetail;
  /** Fires after the initial scan completes and the app is ready. */
  'rz:app:ready': AppEventDetail;
  /** Fires when the app instance is destroyed. */
  'rz:app:destroy': AppEventDetail;
  /** Fires when scope bindings are attached. */
  'rz:scope:connect': ScopeLifecycleDetail;
  /** Fires when scope bindings are detached. */
  'rz:scope:disconnect': ScopeLifecycleDetail;
  /** Fires before the request is sent; cancelable. Listeners can mutate `config`. */
  'rz:fetch:config': FetchConfigDetail;
  /** Fires once indicators are applied, before request interceptors run and the request is sent. */
  'rz:fetch:start': FetchRequestDetail;
  /** Fires if the fetch is aborted. */
  'rz:fetch:abort': FetchRequestDetail;
  /** Fires when the request settles, after success, error, or abort. */
  'rz:fetch:end': FetchRequestDetail;
  /** Fires when the request completes with an OK status. */
  'rz:fetch:success': FetchSuccessDetail;
  /** Fires when the request fails (non-OK status, network error, or timeout). */
  'rz:fetch:error': FetchErrorDetail;
  /** Fires before a push is sent; cancelable. Listeners can mutate `config`. */
  'rz:push:config': PushPullConfigDetail;
  /** Fires once indicators are applied, before request interceptors run and the push is sent. */
  'rz:push:start': PushPullRequestDetail;
  /** Fires if the push is canceled through the `signal` option or `app.destroy()`. */
  'rz:push:abort': PushPullRequestDetail;
  /** Fires when the push completes with an OK status. */
  'rz:push:success': PushPullResultDetail;
  /** Fires when the push fails (non-OK status, network error, or timeout). */
  'rz:push:error': PushPullResultDetail;
  /** Fires when the push settles, after success/error/abort. */
  'rz:push:end': PushPullRequestDetail;
  /** Fires before a pull is sent; cancelable. Listeners can mutate `config`. */
  'rz:pull:config': PushPullConfigDetail;
  /** Fires once indicators are applied, before request interceptors run and the pull is sent. */
  'rz:pull:start': PushPullRequestDetail;
  /** Fires if the pull is aborted by `signal`, `app.destroy()`, or a newer request with the same `abortKey`. */
  'rz:pull:abort': PushPullRequestDetail;
  /** Fires when the pull completes with an OK status. */
  'rz:pull:success': PushPullResultDetail;
  /** Fires when the pull fails (non-OK status, network error, or timeout). */
  'rz:pull:error': PushPullResultDetail;
  /** Fires when the pull settles, after success/error/abort. */
  'rz:pull:end': PushPullRequestDetail;
  /** Fires before a stream is opened or joined; cancelable. Listeners can mutate `config`. */
  'rz:sse:config': SseConfigDetail;
  /** Fires when the stream connects, and again after every successful reconnect. */
  'rz:sse:open': SseConnectionDetail;
  /** Fires for every message the server sends, named or unnamed. */
  'rz:sse:message': SseMessageDetail;
  /** Fires when the connection drops; cancelable. Preventing it suppresses the reconnect. */
  'rz:sse:error': SseErrorDetail;
  /** Fires when an element or `app.sse` call stops receiving a stream. */
  'rz:sse:close': SseCloseDetail;
  /** Fires before patching the store (cancelable; `payload` is mutable). Check `detail.operation` for the source. */
  'rz:store:patch:before': StorePatchBeforeDetail;
  /** Fires after patching the store. Check `detail.operation` for the source. */
  'rz:store:patch': StorePatchDetail;
  /** Fires when a push or pull response isn't applied because the store changed mid-flight. */
  'rz:store:patch:skipped': StorePatchSkippedDetail;
  /** Fires before the content is placed; cancelable. Listeners can mutate `payload`. */
  'rz:dom:place:before': DomPlaceDetail;
  /** Fires after the content has been placed in the DOM. */
  'rz:dom:place': DomPlaceDetail;
}
/** Union of every lifecycle event name the framework can dispatch. */
type LifecycleEvent = keyof LifecycleEventMap;
/**
 * Any value that a reactive directive can bind to. Objects are used for conditional
 * class/style maps; primitives for direct output.
 */
type BindableValue = string | string[] | number | boolean | null | undefined | Record<string, boolean> | Record<string, string>;
/** A no-argument, no-return function. */
type VoidFn = () => void;
/**
 * The object returned by a setup function. Includes standard lifecycle hooks and custom
 * state/methods.
 */
type Scope = Record<string, any> & {
  /** Lifecycle hook, run when the scope connects (bindings attached). */
  connect?: () => void;
  /** Lifecycle hook, run when the scope disconnects (bindings detached). */
  disconnect?: () => void;
};
/**
 * The canonical, resolved representation of a trigger's modifiers.
 *
 * The HTML grammar (`click|debounce-[300ms].once`) is its serialized form, produced by
 * `parseTriggers`. Consumers read fields from this object rather than scanning tokens.
 */
interface TriggerModifiers {
  /** Remove the listener after it fires. Events rejected by a filter don't count. */
  once?: boolean;
  /** Listen during the capture phase. */
  capture?: boolean;
  /** Attach as a passive listener. */
  passive?: boolean;
  /** Attach the listener elsewhere. Filters and trigger sources still act on the element. */
  listenOn?: ListenTarget;
  /** Fire only for events originating outside the element. Listens on `document`. */
  outside?: boolean;
  /** Fire only when the element is the event target, not a descendant. */
  self?: boolean;
  /** Allow unrequested system modifiers to be held. */
  loose?: boolean;
  /** `KeyboardEvent.key` value(s) to match, compared case-insensitively. */
  key?: string | string[];
  /** Require the Control key. */
  ctrl?: boolean;
  /** Require the Alt key. */
  alt?: boolean;
  /** Require the Shift key. */
  shift?: boolean;
  /** Require the Meta key. */
  meta?: boolean;
  /** Call `preventDefault()` before the action runs. */
  prevent?: boolean;
  /** Call `stopPropagation()` before the action runs. */
  stop?: boolean;
  /** Call `stopImmediatePropagation()` before the action runs. */
  stopImmediate?: boolean;
  /** Debounce the action. `true` uses the default wait. */
  debounce?: number | string | true;
  /** Throttle the action. `true` uses the default wait. */
  throttle?: number | string | true;
  /** Run on the leading edge of the timing window. */
  leading?: boolean;
  /** Run on the trailing edge of the timing window. */
  trailing?: boolean;
}
/** The argument each trigger source takes, by trigger name. */
interface TriggerSourceArgs {
  /** How long to wait, in milliseconds or as a duration such as `'5s'`. */
  timeout: number | string;
  /** How often to fire, in milliseconds or as a duration such as `'10s'`. */
  interval: number | string;
  /** The media query to match, such as `'(min-width: 640px)'`. */
  media: string;
  /** How much of the element must be visible to fire, from 0 to 1. */
  intersect: number;
  /** The server event name to listen for. */
  sse: string;
  /** The store to watch and an optional path into it, such as `'cart.items'`. */
  edit: string;
}
/** Trigger sources that can't be named by a string alone, since they need an argument. */
type RequiredArgSource = Exclude<keyof TriggerSourceArgs, 'intersect'>;
/**
 * A trigger source with its argument, written as an object with one key:
 * `{ interval: '10s' }`, `{ edit: 'cart.items' }`. It's the `app.on` form of the
 * `interval-[10s]` trigger in HTML.
 */
type TriggerDescriptor = { [K in keyof TriggerSourceArgs]: { [P in K]: TriggerSourceArgs[K]; } & { [P in Exclude<keyof TriggerSourceArgs, K>]?: never; }; }[keyof TriggerSourceArgs];
/**
 * The event type a name yields: a lifecycle event's typed detail, a native event's
 * own type, or `CustomEvent<any>` for names the DOM doesn't define.
 */
type TriggerEvent<S extends string> = S extends keyof LifecycleEventMap ? CustomEvent<LifecycleEventMap[S]> : S extends keyof HTMLElementEventMap ? HTMLElementEventMap[S] : S extends keyof WindowEventMap ? WindowEventMap[S] : CustomEvent<any>;
/**
 * A listener callback, or an object with `handleEvent`, as `addEventListener` accepts.
 */
type EventCallback<E> = ((ev: E) => void) | {
  handleEvent(ev: E): void;
};
/**
 * Codes for failures an HTTP status doesn't describe.
 *
 * - `CANCELED`: Request was aborted, prevented in `:config`, or dropped by a guard.
 * - `TIMEOUT`: Request exceeded timeout threshold.
 * - `NETWORK_ERROR`: Fetch failed (offline, DNS, CORS, etc.).
 * - `PARSE_ERROR`: Response body couldn't be parsed.
 * - `INVALID_REQUEST`: Request can't be sent as written (a body on GET or HEAD, a
 *   missing or unresolvable URL, or an unserializable body or header).
 * - `INTERNAL_ERROR`: Unexpected error in request engine.
 */
type CustomErrorCode = 'CANCELED' | 'TIMEOUT' | 'NETWORK_ERROR' | 'PARSE_ERROR' | 'INVALID_REQUEST' | 'INTERNAL_ERROR';
/** An HTTP status code, or a custom error code. */
type ErrorCode = CustomErrorCode | number;
/**
 * Normalized error object. Can include a parsed response body for non-OK HTTP
 * responses (JSON object/array or text/HTML string).
 */
interface RequestError {
  /** Human-readable description of the failure. */
  message: string;
  /** The HTTP status code, or a custom code for failures an HTTP status doesn't describe. */
  code: ErrorCode;
  /** The underlying thrown value (native `Error`, `DOMException`, etc.) for non-HTTP failures. */
  original?: any;
  /** Parsed error-response body, for inspection. Aliases `result.data`. Mutating it affects what gets routed/rendered. */
  body?: unknown;
  /** Why a non-OK response's body couldn't be parsed. `code` stays the HTTP status. */
  parseError?: string;
}
/** Request options shared by `rz-fetch` and store sync (`rz-push`/`rz-pull`). */
interface BaseRequestConfig {
  /**
   * The request URL. On a request in progress it's absolute, resolved against `baseUrl`,
   * and doesn't include the query string `params` adds. A `:config` listener or a request
   * interceptor can change it to send the request somewhere else.
   */
  url?: string;
  /**
   * Elements that receive the `rouse-request` class while the request is in flight:
   * an element, or a CSS selector matched within the app root. `null` sets none.
   */
  indicator?: string | Element | null;
  /**
   * Element that initiated the request. Set automatically for declarative requests; passing
   * one to `app.fetch()` adopts that element's directive config and default HTML placement.
   */
  triggerEl?: Element;
  /** Request headers. A `null` value removes the header. Empty strings are sent as-is. */
  headers?: Record<string, string | null>;
  /** Added to the URL's query string. Each key replaces any value the URL already has for it. */
  params?: Record<string, string | number | boolean | null | undefined | Array<string | number | boolean>>;
  /** Skip all registered interceptors for this request. Programmatic only. */
  skipInterceptors?: boolean;
  /** Abort the request after this many milliseconds. */
  timeout?: number;
  /**
   * Groups requests so they don't overlap. A new read replaces an older one still in
   * flight. While a fetch that writes is in flight, new fetches with the same key are
   * ignored until it finishes.
   */
  abortKey?: string | symbol;
}
/** Options for a fetch. */
interface FetchConfig extends BaseRequestConfig {
  /** Request body. Plain objects/arrays are JSON-serialized; a `BodyInit` is sent as-is. */
  body?: BodyInit | Record<string, any> | any[] | null | undefined;
  /**
   * Submit button for a form `triggerEl`. Honors `formaction`, `formmethod`, and
   * `formenctype`, and includes the button's name/value in the payload.
   */
  submitter?: HTMLElement | null;
}
/** Options for `app.fetch`: any `RequestInit` field, plus Rouse's own. */
type FetchRequest = Omit<RequestInit, 'body' | 'headers'> & FetchConfig;
/**
 * A request config once Rouse has resolved it, as `:config` listeners and interceptors
 * see it. `url` is absolute, and `method` and `headers` are always set, so they can be
 * edited in place.
 */
type ResolvedRequest = FetchRequest & Required<Pick<FetchRequest, 'url' | 'method' | 'headers'>>;
/**
 * Read-only view of `ResolvedRequest` for events after `:config`, with `headers`,
 * `params`, and `body` also marked read-only.
 */
type ReadonlyRequest = Readonly<Omit<ResolvedRequest, 'headers' | 'params' | 'body'>> & {
  readonly headers: Readonly<ResolvedRequest['headers']>;
  readonly params?: Readonly<NonNullable<ResolvedRequest['params']>>;
  readonly body?: Readonly<ResolvedRequest['body']>;
};
/**
 * The callable fetch surface. The HTTP method comes from `options.method`,
 * defaulting to `GET`.
 */
type RouseFetch = (resource: string, options?: FetchRequest) => Promise<RouseResponse>;
/** Options for `app.sse`. */
interface SseOptions {
  /**
   * Element the stream binds to and dispatches from (defaults to `app.root`). Passing
   * one adopts its directive config and default HTML placement.
   */
  triggerEl?: Element;
  /** Sends credentials on cross-origin connections. */
  withCredentials?: boolean;
  /** Ends this subscription when aborted. Pass a scope's `term` to end it with the scope. */
  signal?: AbortSignal;
}
/**
 * The callable stream surface. Opens a connection, or joins one already open at the
 * same URL. Returns a closer that releases this caller's reference.
 */
type RouseSse = (resource: string, options?: SseOptions) => VoidFn;
/** The result of a request: the parsed body, any error, and the HTTP details. */
interface RouseResponse<T = any> {
  /**
   * Parsed response body. On a 4xx or 5xx response it's the error body, also on
   * `error.body`. `null` for an empty body, or when no response arrived.
   */
  data: T | null;
  /** Populated on non-OK responses or network failures; `null` on success. */
  error: RequestError | null;
  /** The raw `Response` object from `fetch`, or `null` for non-HTTP failures. */
  response: Response | null;
  /** Flattened response headers as a plain object, or `null` for non-HTTP failures. */
  headers: Record<string, string> | null;
  /** HTTP status code, or `null` for non-HTTP failures. */
  status: number | null;
  /**
   * The request config that produced this response. Resolved, except on a response
   * returned without sending, such as a guard drop.
   */
  config: FetchRequest;
  /** The server's replacement for the `rz-place` value (`Rouse-Place` header), if it sent one. */
  placeOverride?: string | null;
  /** The server's replacement for the `rz-deposit` value (`Rouse-Deposit` header), if it sent one. */
  depositOverride?: string | null;
}
/**
 * Runs before a request is sent. Change the config in place and return nothing, or
 * return the fields to change. Leaving a field out of the returned object doesn't
 * remove it: set it to `undefined` instead.
 */
type RequestInterceptor = (config: ResolvedRequest) => FetchRequest | void | Promise<FetchRequest | void>;
/**
 * Runs after a successful response is received. The return value replaces the response
 * data, so returning nothing sets it to `undefined`.
 */
type ResponseInterceptor = (data: any, response: Response, config: ResolvedRequest) => any | Promise<any>;
/**
 * Runs when a request fails. Edit the error in place and return nothing, return a
 * replacement error, or return the result of `resend()` to end the request with that
 * response.
 */
type ErrorInterceptor = (error: RequestError, config: ResolvedRequest, request: {
  /**
   * Sends the request again with the same config, from the request interceptors on.
   * Resolves with `CANCELED` without sending when `signal` has aborted.
   */
  resend: () => Promise<RouseResponse>;
  /**
   * Aborts when the request is canceled: a newer request with the same `abortKey` started,
   * the `signal` option aborted, or the app was destroyed. Never aborts on `timeout`.
   */
  signal: AbortSignal;
}) => RequestError | RouseResponse | void | Promise<RequestError | RouseResponse | void>;
/** Options for `app.interceptor`. */
interface InterceptorOptions {
  /** Removes the interceptor when aborted. Pass a scope's `term` to remove it with the scope. */
  signal?: AbortSignal;
}
/**
 * A scope setup function. Receives a `ScopeCtx` and returns a `Scope` object, whose
 * properties are what the directives inside the scope can use.
 *
 * @template E - The Element type.
 */
type ScopeSetup<E extends Element = HTMLElement> = (ctx: ScopeCtx<E>) => Scope;
/** Options for `app.on`: a trigger's modifiers, plus a caller abort signal. */
type ListenerOptions = TriggerModifiers & {
  /** Combined with the app lifetime signal. Aborting removes the listener. */
  signal?: AbortSignal;
};
/** An event name `app.on` accepts as a string, excluding sources that need an argument. */
type ListenerEventName<N extends string> = N extends RequiredArgSource ? never : N;
/**
 * Callable signature for `app.on()`. Listens on `app.root` unless an `EventTarget` is
 * passed first, accepting an event name or trigger descriptor plus modifier/signal
 * options, and returns a teardown function.
 */
type BoundOn = {
  <N extends string>(event: ListenerEventName<N>, callback: EventCallback<TriggerEvent<N>>, options?: ListenerOptions): VoidFn;
  (trigger: TriggerDescriptor, callback: EventCallback<CustomEvent<any>>, options?: ListenerOptions): VoidFn;
  <N extends string>(target: EventTarget, event: ListenerEventName<N>, callback: EventCallback<TriggerEvent<N>>, options?: ListenerOptions): VoidFn;
  (target: EventTarget, trigger: TriggerDescriptor, callback: EventCallback<CustomEvent<any>>, options?: ListenerOptions): VoidFn;
};
/**
 * The context object passed into every scope setup function.
 *
 * @template E - The Element type.
 */
type ScopeCtx<E extends Element = HTMLElement> = {
  /** The `rz-scope` element this scope is mounted on. */
  host: E;
  /**
   * The app this scope is mounted in. Listeners, requests, streams, and interceptors
   * registered through it last as long as the app unless given `signal: term`, or
   * removed in `disconnect()`.
   */
  app: RouseApp;
  /**
   * Aborted when the scope is destroyed. Pass it as `signal` to `app.on`, `app.fetch`,
   * `app.sse`, or `app.interceptor` to end what they start along with the scope.
   */
  term: AbortSignal;
  /**
   * Binds the directives in a subtree you inserted without waiting for Rouse to notice it.
   * Network directives such as `rz-fetch`, and nested scopes, still wait. Does nothing
   * during setup, since the whole region is bound when setup returns.
   */
  scan: (newNode: Element) => void;
};
/**
 * The context passed to handler functions: event handlers, one-way binding
 * formatters, and other scope/store methods.
 *
 * @template E - The Element type.
 */
type HandlerCtx<E extends Element = HTMLElement> = {
  /** The element the directive is bound to. */
  el: E;
  /**
   * The triggering DOM event, or a synthetic `CustomEvent` when the handler runs
   * without one (e.g. a function used to compute a one-way binding value).
   */
  e: Event;
  /** Current `rz-render` loop context. Both fields are `null` outside a render instance. */
  render: {
    item: unknown;
    index: number | null;
  };
};
/**
 * `HandlerCtx` for handlers bound inside an `rz-render` instance: the loop item
 * is typed, and `render` is guaranteed present (non-null).
 *
 * @template Item - The type of the render item.
 * @template E - The Element type.
 */
type RenderHandlerCtx<Item, E extends Element = HTMLElement> = Omit<HandlerCtx<E>, 'render'> & {
  /** Current `rz-render` loop context. */
  render: {
    item: Item;
    index: number;
  };
};
type PluginName = 'sync' | 'sse';
/**
 * Options added to `app.store()` by plugins. Empty by default, so plugin options like
 * `url` are type errors until the plugin is imported.
 */
interface StoreOptions {}
/**
 * Manages an app's stores by name (`app.stores`). Scoped per app so stores stay isolated.
 */
declare class StoreManager {
  #private;
  private app;
  constructor(app: RouseApp);
  /**
   * Replaces the store's data without sending a request. With the `sync` plugin, also
   * resets the baseline for `revert()` and clears unsaved changes (useful for
   * server-rendered state).
   */
  update<T extends object = any>(storeName: string | null | undefined, state: object): T;
  /**
   * Applies a payload to the store as a JSON Merge Patch, firing the same
   * `rz:store:patch:*` events as a push or pull. With the `sync` plugin, patched keys
   * count as synced while omitted keys keep unsaved changes.
   *
   * @returns `false` if the store does not exist or a listener canceled the patch.
   */
  deposit(storeName: string | null | undefined, payload: object, options?: {
    response?: RouseResponse;
    operation?: 'fetch' | 'sse';
  }): boolean;
  /** Returns the reactive proxy for a store, or `undefined`. */
  get<T extends object = any>(storeName: string | null | undefined): T | undefined;
  /** Returns a deep-cloned, non-reactive copy of the store's data, or `undefined`. */
  snapshot<T = any>(storeName: string | null | undefined): T | undefined;
  /**
   * Drops a store and all of its manager state.
   *
   * Existing references to the proxy keep working but desync: edits through them
   * won't fire `edit` triggers, and an in-flight request won't apply its response.
   */
  remove(storeName: string | null | undefined): void;
}
/**
 * Saves the state to Web Storage on every change and restores it on creation.
 * `persist` and `persistKey` are passed together or not at all.
 */
type PersistOptions = {
  persist?: undefined;
  persistKey?: undefined;
} | {
  /** Storage area: `'local'` (`localStorage`) or `'session'` (`sessionStorage`). */
  persist: PersistStorage;
  /**
   * Storage key, used verbatim. Must be stable across page loads and unique on the
   * page.
   */
  persistKey: string;
};
/** Options for `reactive()`. */
type ReactiveOptions = PersistOptions;
/**
 * Returns a deeply reactive proxy of a plain object or array. Other values are
 * returned as is. Pass `persist` and `persistKey` to keep the state across page loads.
 *
 * @throws If the `persist` options are invalid.
 *
 * @example
 * const state = reactive({ count: 0 });
 * const prefs = reactive({ theme: 'light' }, { persist: 'local', persistKey: 'prefs' });
 */
export declare function reactive<T extends object>(target: T, options?: ReactiveOptions): T;
/**
 * Runs `fn` and defers effects until it returns, so each effect runs at most once
 * for all the writes inside it. Returns `fn`'s result.
 *
 * - Reads inside `fn`, including computed values, return current state. Only effects
 *   wait, so the DOM updates when the outermost `batch()` returns.
 * - Nested calls run their effects once, when the outermost call returns.
 * - If `fn` throws, effects for the writes before the throw still run, and the error
 *   propagates.
 * - Writes after an `await` inside `fn` are not batched.
 *
 * @param fn - A synchronous function that writes state.
 */
export declare function batch<T>(fn: () => T): T;
/**
 * Optional plugin installed into an app via `rouse({ plugins })`. Must match the core
 * library version.
 */
interface RousePlugin {
  readonly name: PluginName;
  readonly version: string;
}
/** Options for `rouse()`. */
interface RouseConfig {
  /** Element or selector where the app mounts. Defaults to `document.documentElement`. */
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
  /** Default scope activation strategy. Overridden by `rz-wake`. */
  wake?: string;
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
  credentials?: RequestCredentials;
  timeout: number;
  wake: string;
  /** The installed plugins, each listed once. */
  plugins: readonly RousePlugin[];
}
/**
 * A Rouse application instance. It holds the root element, stores, registered scopes,
 * network interceptors, and the `fetch` and `on` helpers.
 *
 * Creating an app touches the DOM only to claim the root. No directives are read
 * until `start()`, so stores and scopes can be registered in any order first. A root
 * hosts one app at a time, and the constructor throws rather than attach a second.
 */
export declare class RouseApp {
  #private;
  /** The element the app owns. `app.on` listens on it by default. */
  readonly root: HTMLElement;
  /** The options passed to `rouse()`, with defaults filled in. */
  readonly config: Readonly<ResolvedConfig>;
  /** The app's stores, accessed and managed by name. */
  stores: StoreManager;
  /** `true` once `rz:app:ready` has fired. */
  isReady: boolean;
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
  fetch: RouseFetch;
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
  on: BoundOn;
  /**
   * Resolves the root, marks it with `data-rouse-app`, and wires the stores, scopes,
   * interceptors, and app-lifetime `AbortController`.
   *
   * @throws If the root cannot be found, or already has an app attached.
   */
  constructor(config?: RouseConfig);
  /**
   * Registers a scope setup function by name for `data-rz-scope`.
   *
   * An element is wired when it's scanned. One scanned before its name is registered
   * is skipped with a warning and not picked up later.
   *
   * @example
   * app.scope('counter', ({ host, app }) => { ... });
   */
  scope<E extends Element = HTMLElement>(name: string, setup: ScopeSetup<E>): this;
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
  store<T extends object>(name: string, data: T, config?: StoreOptions & PersistOptions): T;
  /**
   * Places an HTML string into the page, as `rz-place` does.
   *
   * A selector updates every match within `app.root`, including the root. `position`
   * defaults to `innerHTML`. The HTML isn't sanitized.
   *
   * @returns `true` if anything was placed.
   *
   * @example
   * app.place('#feed', html, { position: 'beforeend' });
   */
  place(target: Element | string, content: string, options?: PlaceOptions): boolean;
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
  interceptor(phase: 'request', fn: RequestInterceptor, options?: InterceptorOptions): VoidFn;
  interceptor(phase: 'response', fn: ResponseInterceptor, options?: InterceptorOptions): VoidFn;
  interceptor(phase: 'error', fn: ErrorInterceptor, options?: InterceptorOptions): VoidFn;
  /**
   * Scans markup under `root`, creates stores, mounts scopes, binds directives, and
   * starts observing DOM mutations.
   *
   * Fires `rz:app:start` before scanning, and `rz:app:ready` on the next animation frame
   * once `isReady` is true. Subsequent calls or calls after `destroy()` warn and do
   * nothing.
   *
   * @example
   * document.addEventListener('DOMContentLoaded', () => app.start());
   */
  start(): void;
  /**
   * Stops DOM observation, unmounts scopes, unbinds directives, fires `rz:app:destroy`,
   * and aborts the app's signal.
   *
   * Final and irreversible: aborts `app.on` listeners and in-flight requests, and
   * `start()` cannot run again. No-ops if never started or already destroyed.
   */
  destroy(): void;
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
export declare function rouse(config?: RouseConfig): RouseApp;
/** Dispatches a bubbling custom event from `el`. `options` overrides the defaults. */
export declare function dispatch<N extends string>(el: EventTarget, name: N, detail?: N extends keyof LifecycleEventMap ? LifecycleEventMap[N] : any, options?: CustomEventInit): CustomEvent<N extends keyof LifecycleEventMap ? LifecycleEventMap[N] : any>;
/** Options for the two-argument form of `effect()`. */
interface EffectOptions {
  /** Skip the first `apply`. The next call gets the initial value as `prev`. */
  defer?: boolean;
}
/**
 * Runs `fn` now, and again whenever a reactive value it read changes.
 *
 * If `fn` returns a function, that function is a cleanup. It runs before each re-run
 * and when the effect stops. Any other return value is ignored.
 *
 * Stops with the scope when called during setup or `connect()`, and with the outer effect
 * when created inside one. Otherwise it runs until the returned function is called.
 *
 * @param fn - The side effect. Every reactive read inside it is tracked.
 * @returns A function that stops the effect.
 *
 * @example
 * const stop = effect(() => console.log(state.count));
 */
export declare function effect(fn: () => unknown): () => void;
/**
 * Runs `apply` now, and again whenever the value `compute` returns changes.
 *
 * Only reads inside `compute` are tracked, and a mutated array or object doesn't
 * count as a change. A function `apply` returns runs as cleanup. Created in a handler
 * or after an `await`, the effect runs until you call the returned function.
 *
 * @example
 * effect(
 *   () => state.query,
 *   (query) => { document.title = query; },
 * );
 */
export declare function effect<T>(compute: {
  (): T;
  (value: T): void;
} | (() => T), apply: (value: T, prev: T | undefined, stop: () => void) => unknown, options?: EffectOptions): () => void;
/** Options for `selection()`. */
interface SelectionOptions {
  /** Allows more than one selected item. By default, selecting an item deselects the rest. */
  multiple?: boolean;
  /**
   * Field path that identifies an item, such as `'id'`. Without it, items are identified
   * by their position in the list, so the selection stays on a position when the list
   * reorders.
   */
  key?: string;
  /** Clears the selection whenever the value this returns changes. */
  clearOn?: () => unknown;
}
/**
 * Selection state for the items of a rendered list. The item methods take the handler
 * context, so a binding or an event handler can name them directly. They work without
 * `this`.
 */
interface Selection<Key = unknown> {
  /** Checks if the item is selected, re-running bindings only when the result flips. */
  isSelected(ctx: HandlerCtx<Element>): boolean;
  /** Toggles the item's selection and returns its new selected state. */
  toggle(ctx: HandlerCtx<Element>): boolean;
  /** Selects the item. Without `multiple`, deselects the rest. */
  select(ctx: HandlerCtx<Element>): void;
  /** Deselects the item. */
  deselect(ctx: HandlerCtx<Element>): void;
  /** Deselects every item. */
  clear(): void;
  /** Replaces the selection. Without `multiple`, keeps only the last key. */
  set(keys: Iterable<Key>): void;
  /** The selected keys, in selection order. Reactive. */
  readonly keys: readonly Key[];
}
/**
 * Tracks which items of a rendered list are selected, without writing to the list's data.
 *
 * Items are identified by position unless you pass `key`. Return the selection from
 * setup so bindings and `rz-on` can name its methods.
 *
 * @example
 * const days = selection({ key: 'date' });
 * return { days };
 * // <li data-rz-class="active: days.isSelected" data-rz-on="click: days.toggle">
 */
export declare function selection<Key = unknown>(options?: SelectionOptions): Selection<Key>;
export { type BindableValue, type EffectOptions, type ErrorInterceptor, type FetchRequest, type HandlerCtx, type LifecycleEvent, type LifecycleEventMap, type PersistStorage, type ReactiveOptions, type RenderHandlerCtx, type RequestError, type RequestInterceptor, type ResponseInterceptor, type RouseConfig, type RousePlugin, type RouseResponse, type RouseSse, type ScopeCtx, type ScopeSetup, type Selection, type SelectionOptions, type SseOptions, type StoreManager, type StoreOptions, rouse as default };
//# sourceMappingURL=rouse.d.ts.map