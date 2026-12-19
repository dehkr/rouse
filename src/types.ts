import type { RouseApp } from './app';
import type {
  DirectiveSlug,
  ListenTarget,
  PlacePosition,
  RENDER_FRAME,
} from './core/constants';

export type { DirectiveSlug };

/** Detail for `rz:app:start`, `rz:app:ready`, and `rz:app:destroy`. */
export interface AppEventDetail {
  /** The app instance the event fired from. */
  app: RouseApp;
}

/** Detail for `rz:scope:connect` and `rz:scope:disconnect`. */
export interface ScopeLifecycleDetail {
  /** The scope's host element. Identifies the scope when the event fires from the app root. */
  host: HTMLElement;
  /**
   * Object returned by the scope setup function. On `rz:scope:disconnect`, use it for
   * identification only since the scope is tearing down.
   */
  instance: Scope;
}

/** Detail for `rz:fetch:config`. */
export interface FetchConfigDetail {
  /**
   * Request config shared with interceptors and the response. Listeners on `rz:fetch:config` can
   * mutate fields (including `url` and `method`) in place; reassigning `config` has no effect.
   */
  config: ResolvedRequest;
}

/** Detail for `rz:fetch:start`, `rz:fetch:abort`, and `rz:fetch:end`. */
export interface FetchRequestDetail {
  /** Read-only request config. Mutate requests in `rz:fetch:config` or a request interceptor instead. */
  config: ReadonlyRequest;
}

/** Detail for `rz:fetch:success`: the full response object. */
export type FetchSuccessDetail = RouseResponse;

/** Detail for `rz:fetch:error`: the full response object. */
export type FetchErrorDetail = RouseResponse;

/** Detail for `rz:push:config` and `rz:pull:config`. */
export interface PushPullConfigDetail {
  /** Name of the store being synced. */
  storeName: string;
  /**
   * Request config shared with interceptors and the response. Listeners on `:config`
   * can mutate fields (including `url`) in place; reassigning `config` has no effect.
   */
  config: ResolvedRequest;
}

/** Detail for `rz:push` and `rz:pull` `:start`, `:abort`, and `:end`. */
export interface PushPullRequestDetail {
  /** Name of the store being synced. */
  storeName: string;
  /** Read-only request config. Mutate requests in `:config` or a request interceptor instead. */
  config: ReadonlyRequest;
}

/** A stream's resolved connection config, carried on every `rz:sse:*` detail. */
export interface SseConnectionConfig {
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
export type SseCloseReason = 'teardown' | 'released' | 'canceled' | 'failed';

/** Detail for `rz:sse:open`. */
export interface SseConnectionDetail {
  /** The stream's connection config. */
  config: SseConnectionConfig;
}

/** Detail for `rz:sse:close`. */
export interface SseCloseDetail extends SseConnectionDetail {
  /** What ended the stream. */
  reason: SseCloseReason;
}

/**
 * Detail for `rz:sse:config` (cancelable; fires before a stream is opened or joined).
 * Listeners can mutate `config` in place; reassigning it has no effect.
 */
export interface SseConfigDetail extends SseConnectionDetail {}

/** Detail for `rz:sse:message`. */
export interface SseMessageDetail<T = unknown> extends SseConnectionDetail {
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
export interface SseErrorDetail extends SseConnectionDetail {
  /** Consecutive failed attempts, reset to zero on every successful `rz:sse:open`. */
  attempt: number;
}

/**
 * Detail for `rz:push`/`rz:pull` `:success` and `:error`: the full response, plus the
 * store name.
 */
export interface PushPullResultDetail {
  /** Name of the store being synced. */
  storeName: string;
  /** The full response object that settled the request. */
  result: RouseResponse;
}

/** Shared fields present on every `rz:store:patch:*` event detail. */
export interface BaseStorePatch {
  /** Name of the store being patched. */
  storeName: string;
  /** What produced the payload. `app.stores.deposit()` reports `'fetch'` unless told otherwise. */
  operation: 'push' | 'pull' | 'fetch' | 'sse';
}

/** Detail for `rz:store:patch`. */
export interface StorePatchDetail extends BaseStorePatch {
  /** The store's local data after the successful patch. */
  data: any;
  /** The response that drove the patch. */
  response?: RouseResponse;
  /** The server payload applied to the store, when provided. */
  payload?: any;
}

/** Detail for `rz:store:patch:before`. */
export interface StorePatchBeforeDetail extends BaseStorePatch {
  /** The store's current local data, about to be patched. */
  data: any;
  /** The server payload about to be applied, when provided. */
  payload?: any;
}

/** Detail for `rz:store:patch:skipped`. */
export interface StorePatchSkippedDetail extends BaseStorePatch {
  /** The store's local data, with the unsaved edits that were kept. */
  localData: any;
  /** The server payload that was not applied. */
  serverData: any;
  /** The response carrying the server data. */
  response: RouseResponse;
}

/** Detail for `rz:dom:place:before` and `rz:dom:place`. */
export interface DomPlaceDetail {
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
export interface PlaceOptions {
  /** Where the content goes relative to the target. Defaults to `innerHTML`. */
  position?: PlacePosition;
}

/** Maps every lifecycle event name to the shape of `event.detail`. */
export interface LifecycleEventMap {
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
export type LifecycleEvent = keyof LifecycleEventMap;

/** The `rz:store:patch*` subset, fired from a store's element. */
export type StorePatchEvent = Extract<LifecycleEvent, `rz:store:patch${string}`>;

/**
 * Any value that a reactive directive can bind to. Objects are used for conditional
 * class/style maps; primitives for direct output.
 */
export type BindableValue =
  | string
  | string[]
  | number
  | boolean
  | null
  | undefined
  | Record<string, boolean>
  | Record<string, string>;

/** Any callable. Used where a function's signature is intentionally unconstrained. */
export type AnyFn = (...args: any[]) => any;

/** A no-argument, no-return function. */
export type VoidFn = () => void;

/** An event handler that optionally receives the triggering `Event`. */
export type ActionFn = (e?: Event) => void;

/**
 * The object returned by a setup function. Includes standard lifecycle hooks and custom
 * state/methods.
 */
export type Scope = Record<string, any> & {
  /** Lifecycle hook, run when the scope connects (bindings attached). */
  connect?: () => void;
  /** Lifecycle hook, run when the scope disconnects (bindings detached). */
  disconnect?: () => void;
};

/**
 * One `rz-render` instance's own state: its item, its position, and the state it
 * layers over. Read by `~item`, and snapshotted for handlers as `HandlerCtx.render`.
 */
export interface RenderFrame {
  /** The current item: the element in array mode, otherwise the rendered value itself. */
  item: unknown;
  /** Zero-based position of this instance within the render. */
  index: number;
  /** The parent state this instance's context layers over. */
  parent: Scope;
}

/**
 * Per-instance binding context for `rz-render` templates. Extends `Scope` structurally
 * with a reserved symbol for `RenderFrame`, without lifecycle hooks or `ScopeCtx`.
 */
export type RenderContext = Scope & {
  [RENDER_FRAME]?: RenderFrame;
};

/**
 * The canonical, resolved representation of a trigger's modifiers.
 *
 * The HTML grammar (`click|debounce-[300ms].once`) is its serialized form, produced by
 * `parseTriggers`. Consumers read fields from this object rather than scanning tokens.
 */
export interface TriggerModifiers {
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
export interface TriggerSourceArgs {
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

/** A trigger source's argument, of any source. */
export type TriggerArg = TriggerSourceArgs[keyof TriggerSourceArgs];

/** Trigger sources that can't be named by a string alone, since they need an argument. */
export type RequiredArgSource = Exclude<keyof TriggerSourceArgs, 'intersect'>;

/**
 * A trigger source with its argument, written as an object with one key:
 * `{ interval: '10s' }`, `{ edit: 'cart.items' }`. It's the `app.on` form of the
 * `interval-[10s]` trigger in HTML.
 */
export type TriggerDescriptor = {
  [K in keyof TriggerSourceArgs]: { [P in K]: TriggerSourceArgs[K] } & {
    [P in Exclude<keyof TriggerSourceArgs, K>]?: never;
  };
}[keyof TriggerSourceArgs];

/** Parsed trigger event with its resolved modifiers. */
export type TriggerDef = {
  /** The DOM event or trigger-source name, stripped of its argument and modifiers. */
  event: string;
  /** The trigger's raw bracketed argument (`timeout-[5s]`). Resolved into the source's argument at dispatch. */
  arg?: string;
  /** The trigger's resolved modifiers. */
  options: TriggerModifiers;
};

/**
 * A trigger paired with its subject. `subject` is `null` when the directive resolves the
 * URL/target from the element itself.
 */
export type TriggerSubjectPair = {
  /** The parsed trigger event and its modifiers. */
  trigger: TriggerDef;
  /** The URL/target the trigger acts on, or `null` when resolved from the element. */
  subject: string | null;
};

/**
 * The event type a name yields: a lifecycle event's typed detail, a native event's
 * own type, or `CustomEvent<any>` for names the DOM doesn't define.
 */
export type TriggerEvent<S extends string> = S extends keyof LifecycleEventMap
  ? CustomEvent<LifecycleEventMap[S]>
  : S extends keyof HTMLElementEventMap
    ? HTMLElementEventMap[S]
    : S extends keyof WindowEventMap
      ? WindowEventMap[S]
      : CustomEvent<any>;

/**
 * A listener callback, or an object with `handleEvent`, as `addEventListener` accepts.
 */
export type EventCallback<E> = ((ev: E) => void) | { handleEvent(ev: E): void };

/**
 * Binds state to an element, once per `key: value` segment. Paths resolve against the
 * nearest render item or awake scope; outside both, only `@store` paths resolve.
 */
export interface BoundDirective {
  /** The `rz-*` attribute name (prefix omitted) this directive handles. */
  slug: DirectiveSlug;
  /**
   * Bind only the first `[key: value]` segment, warning that the rest are ignored.
   * Set on directives that bind one subject per element, where extra comma-separated
   * segments would create competing bindings on an element.
   */
  singleValue?: boolean;
  /**
   * Attach the binding for one pre-split `[key: value]` segment: `key` is the
   * trigger/token, `value` the subject. A bare segment, such as `rz-text="name"`,
   * arrives as `key` with an empty `value`. `scope` is the owning `Scope`, or
   * `EMPTY_SCOPE` when globally mounted. Returns the binding's cleanups, empty if
   * nothing was bound.
   */
  bind: (
    el: Element,
    scope: Scope,
    app: RouseApp,
    key: string,
    value: string,
  ) => VoidFn[];
}

/**
 * Acts on an element's `[trigger]: [subject]` pairs without binding to state, so it
 * mounts once per element when the element appears, whether or not its scope is awake.
 */
export interface MountedDirective {
  /** The `rz-*` attribute name (prefix omitted) this directive handles. */
  slug: DirectiveSlug;
  /**
   * Attaches the element's triggers from its parsed pairs and returns their cleanups,
   * which run when the element leaves the DOM. Core calls it once per element, always
   * with at least one pair.
   */
  mount: (el: Element, app: RouseApp, pairs: TriggerSubjectPair[]) => VoidFn[];
}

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
export type CustomErrorCode =
  | 'CANCELED'
  | 'TIMEOUT'
  | 'NETWORK_ERROR'
  | 'PARSE_ERROR'
  | 'INVALID_REQUEST'
  | 'INTERNAL_ERROR';

/** An HTTP status code, or a custom error code. */
export type ErrorCode = CustomErrorCode | number;

/**
 * Normalized error object. Can include a parsed response body for non-OK HTTP
 * responses (JSON object/array or text/HTML string).
 */
export interface RequestError {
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
export interface BaseRequestConfig {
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
  params?: Record<
    string,
    string | number | boolean | null | undefined | Array<string | number | boolean>
  >;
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
export interface FetchConfig extends BaseRequestConfig {
  /** Request body. Plain objects/arrays are JSON-serialized; a `BodyInit` is sent as-is. */
  body?: BodyInit | Record<string, any> | any[] | null | undefined;
  /**
   * Submit button for a form `triggerEl`. Honors `formaction`, `formmethod`, and
   * `formenctype`, and includes the button's name/value in the payload.
   */
  submitter?: HTMLElement | null;
}

/** Options for `app.fetch`: any `RequestInit` field, plus Rouse's own. */
export type FetchRequest = Omit<RequestInit, 'body' | 'headers'> & FetchConfig;

/**
 * A request config once Rouse has resolved it, as `:config` listeners and interceptors
 * see it. `url` is absolute, and `method` and `headers` are always set, so they can be
 * edited in place.
 */
export type ResolvedRequest = FetchRequest &
  Required<Pick<FetchRequest, 'url' | 'method' | 'headers'>>;

/**
 * Read-only view of `ResolvedRequest` for events after `:config`, with `headers`,
 * `params`, and `body` also marked read-only.
 */
export type ReadonlyRequest = Readonly<
  Omit<ResolvedRequest, 'headers' | 'params' | 'body'>
> & {
  readonly headers: Readonly<ResolvedRequest['headers']>;
  readonly params?: Readonly<NonNullable<ResolvedRequest['params']>>;
  readonly body?: Readonly<ResolvedRequest['body']>;
};

/**
 * The callable fetch surface. The HTTP method comes from `options.method`,
 * defaulting to `GET`.
 */
export type RouseFetch = (
  resource: string,
  options?: FetchRequest,
) => Promise<RouseResponse>;

/** Options for `app.sse`. */
export interface SseOptions {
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
export type RouseSse = (resource: string, options?: SseOptions) => VoidFn;

/** The result of a request: the parsed body, any error, and the HTTP details. */
export interface RouseResponse<T = any> {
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
 * Minimal payload shape accepted by the `rz-place` and `rz-deposit` router, satisfied
 * structurally by both fetch responses and SSE messages.
 */
export interface RoutablePayload {
  /** The payload to place. */
  data: unknown;
  /** Carries the element whose `rz-place` or `rz-deposit` names the destination. */
  config?: { triggerEl?: Element };
  /** Set on a failed fetch, which routes only to a destination the server names. */
  error?: RequestError | null;
  /** Server-supplied `rz-place` override. Never set on the stream path. */
  placeOverride?: string | null;
  /** Server-supplied `rz-deposit` override. Never set on the stream path. */
  depositOverride?: string | null;
}

/**
 * Runs before a request is sent. Change the config in place and return nothing, or
 * return the fields to change. Leaving a field out of the returned object doesn't
 * remove it: set it to `undefined` instead.
 */
export type RequestInterceptor = (
  config: ResolvedRequest,
) => FetchRequest | void | Promise<FetchRequest | void>;

/**
 * Runs after a successful response is received. The return value replaces the response
 * data, so returning nothing sets it to `undefined`.
 */
export type ResponseInterceptor = (
  data: any,
  response: Response,
  config: ResolvedRequest,
) => any | Promise<any>;

/**
 * Runs when a request fails. Edit the error in place and return nothing, return a
 * replacement error, or return the result of `resend()` to end the request with that
 * response.
 */
export type ErrorInterceptor = (
  error: RequestError,
  config: ResolvedRequest,
  request: {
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
  },
) => RequestError | RouseResponse | void | Promise<RequestError | RouseResponse | void>;

/** The three points in the request lifecycle where interceptors can be registered. */
export type InterceptorPhase = 'request' | 'response' | 'error';

/** Options for `app.interceptor`. */
export interface InterceptorOptions {
  /** Removes the interceptor when aborted. Pass a scope's `term` to remove it with the scope. */
  signal?: AbortSignal;
}

/**
 * A scope setup function. Receives a `ScopeCtx` and returns a `Scope` object, whose
 * properties are what the directives inside the scope can use.
 *
 * @template E - The Element type.
 */
export type ScopeSetup<E extends Element = HTMLElement> = (ctx: ScopeCtx<E>) => Scope;

/** Options for `app.on`: a trigger's modifiers, plus a caller abort signal. */
export type ListenerOptions = TriggerModifiers & {
  /** Combined with the app lifetime signal. Aborting removes the listener. */
  signal?: AbortSignal;
};

/** An event name `app.on` accepts as a string, excluding sources that need an argument. */
export type ListenerEventName<N extends string> = N extends RequiredArgSource ? never : N;

/**
 * Callable signature for `app.on()`. Listens on `app.root` unless an `EventTarget` is
 * passed first, accepting an event name or trigger descriptor plus modifier/signal
 * options, and returns a teardown function.
 */
export type BoundOn = {
  <N extends string>(
    event: ListenerEventName<N>,
    callback: EventCallback<TriggerEvent<N>>,
    options?: ListenerOptions,
  ): VoidFn;
  (
    trigger: TriggerDescriptor,
    callback: EventCallback<CustomEvent<any>>,
    options?: ListenerOptions,
  ): VoidFn;
  <N extends string>(
    target: EventTarget,
    event: ListenerEventName<N>,
    callback: EventCallback<TriggerEvent<N>>,
    options?: ListenerOptions,
  ): VoidFn;
  (
    target: EventTarget,
    trigger: TriggerDescriptor,
    callback: EventCallback<CustomEvent<any>>,
    options?: ListenerOptions,
  ): VoidFn;
};

/**
 * The context object passed into every scope setup function.
 *
 * @template E - The Element type.
 */
export type ScopeCtx<E extends Element = HTMLElement> = {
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
export type HandlerCtx<E extends Element = HTMLElement> = {
  /** The element the directive is bound to. */
  el: E;
  /**
   * The triggering DOM event, or a synthetic `CustomEvent` when the handler runs
   * without one (e.g. a function used to compute a one-way binding value).
   */
  e: Event;
  /** Current `rz-render` loop context. Both fields are `null` outside a render instance. */
  render: { item: unknown; index: number | null };
};

/**
 * `HandlerCtx` for handlers bound inside an `rz-render` instance: the loop item
 * is typed, and `render` is guaranteed present (non-null).
 *
 * @template Item - The type of the render item.
 * @template E - The Element type.
 */
export type RenderHandlerCtx<Item, E extends Element = HTMLElement> = Omit<
  HandlerCtx<E>,
  'render'
> & {
  /** Current `rz-render` loop context. */
  render: { item: Item; index: number };
};
