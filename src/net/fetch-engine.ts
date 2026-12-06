/*
 * A request never aborts a write. Under one abort key a new request replaces a read in
 * flight, and is dropped while a write is: the server has usually acted on the write,
 * so aborting it only discards its response. An explicit abort key is not an opt-out.
 * Don't disable the trigger by default while it's in flight; the guard already covers
 * it, and `rz-disable` is the opt-in.
 *
 * A body's encoding is declared, never inferred from its sources. Rouse doesn't own a
 * fetch endpoint, so unlike push it can't prescribe one.
 */
import type { RouseApp } from '../app';
import { hasDirective, isDisabled } from '../core/elements';
import { isSafeMethod } from '../core/constants';
import { err, warn } from '../core/diagnostics';
import { readTriggerValues } from '../dom/forms';
import { routePayload } from '../dom/payload-router';
import type { FetchRequest, ResolvedRequest, RouseResponse } from '../types';
import { type LifecycleHandle, PREVENTED, runRequestLifecycle } from './lifecycle';
import { invalidUrl, parseRequestUrl } from './payload';
import { readSend } from './send';
import { resolveRequestConfig } from './config';
import { request } from './request';
import { errorResponse, isJsonType, ownOriginHeaders } from './response';

const abortKeys = new WeakMap<Element, symbol>();
// Per app: an `abortKey` string written in one app must not block another app's fetches
const writesInFlight = new WeakMap<RouseApp, Set<string | symbol>>();

/**
 * Runs a fetch. Resolves the URL and merged request config, drives the `rz:fetch:*`
 * lifecycle, and routes the response payload. A failure comes back as a `RouseResponse`
 * carrying an error.
 *
 * `options.triggerEl` is the element the request originates from, set by the declarative
 * path. It gates everything element-derived: config attributes, field extraction, the
 * disabled guard, and the abort key. It's the node the lifecycle events fire from. A
 * programmatic fetch doesn't have a triggerEl, but it can be set manually via config.
 *
 * A request never aborts a write. While a write is in flight under an abort key, new
 * requests under that key are dropped. The key is the element's own unless one is set
 * explicitly, so elements sharing a key share the guard.
 *
 * `options.submitter` is the button that submitted a form trigger. Its `formaction`,
 * `formmethod`, and `formenctype` override the form's, and its value joins the form's
 * fields. It's ignored on any other trigger.
 */
export async function runFetch(
  app: RouseApp,
  options: FetchRequest,
): Promise<RouseResponse> {
  const triggerEl = options.triggerEl ?? null;
  // Lifecycle events always need a node to fire from, triggerEl or not
  const hostEl = triggerEl ?? app.root;

  try {
    if (triggerEl) {
      // A debounced or queued trigger can fire after the element is gone
      if (!triggerEl.isConnected) {
        return errorResponse(options, {
          message: 'Element disconnected from DOM',
          code: 'CANCELED',
        });
      }

      if (isDisabled(triggerEl)) {
        return errorResponse(options, {
          message: 'Element is disabled',
          code: 'CANCELED',
        });
      }
    }

    // Only a form has a submitter, and its attributes beat the form's own
    const submitter =
      triggerEl instanceof HTMLFormElement ? (options.submitter ?? null) : null;

    const rawUrl = submitter?.getAttribute('formaction') ?? options.url;

    // Resolved before `:config`, so listeners and interceptors see the URL that's sent
    const resolved = rawUrl ? parseRequestUrl(rawUrl, app.config.baseUrl) : null;
    if (!resolved) {
      const message = rawUrl ? invalidUrl(rawUrl) : 'Missing URL for the fetch request.';
      if (__DEV__) {
        warn(message, ...(triggerEl ? [triggerEl] : []));
      }
      return errorResponse(options, { message, code: 'INVALID_REQUEST' });
    }
    const url = resolved.href;

    const finalRequestInit = resolveRequestConfig(triggerEl, app);
    const formMethod =
      triggerEl instanceof HTMLFormElement ? triggerEl.getAttribute('method') : undefined;

    // Prioritization: submitter -> rz-fetch -> form attribute -> 'GET'
    const method = (
      submitter?.getAttribute('formmethod') ||
      options.method ||
      formMethod ||
      'GET'
    ).toUpperCase();

    // No `triggerEl` means no element to key on, so a programmatic caller opts
    // into deduping by setting the `abortKey` option.
    const abortKey =
      options.abortKey ||
      finalRequestInit.abortKey ||
      (triggerEl ? getAbortKey(triggerEl) : undefined);

    // The server may have already acted on a write, so aborting it can't undo anything
    // and only discards the response. Requests under its key wait for it to settle instead.
    // Checked after the method is resolved, since a `formmethod` can make a form's GET a
    // write, and before `:config`, so a dropped request never reaches the abort registry.
    const writes = writesInFlight.get(app) ?? new Set<string | symbol>();
    writesInFlight.set(app, writes);
    if (abortKey && writes.has(abortKey)) {
      return errorResponse(options, {
        message: 'A write is in flight for this abort key',
        code: 'CANCELED',
      });
    }

    // Programmatic headers merge per key with the resolved declarative layers,
    // matching how those layers combine with each other. `null` removes one.
    const headers: RequestHeaders = { ...finalRequestInit.headers, ...options.headers };

    // An explicit body is the whole body, so the element contributes nothing
    const hasExplicitBody = options.body !== undefined;
    const payload =
      triggerEl && !hasExplicitBody
        ? resolvePayload(triggerEl, submitter, method, headers, app)
        : {};

    if (__DEV__ && triggerEl && hasExplicitBody && hasDirective(triggerEl, 'send')) {
      warn('rz-send: ignored because a body was passed to app.fetch().', triggerEl);
    }

    // Final unified config object
    const finalOptions: ResolvedRequest = {
      ...finalRequestInit,
      ...options,
      ...payload,
      url,
      method,
      // A multipart body replaces the headers to drop a declared Content-Type
      headers: payload.headers ?? headers,
      // Params merge per key like headers, so a programmatic param can override one
      // value from the element without discarding the rest
      params: { ...payload.params, ...options.params },
      abortKey,
    };

    // A fetch without a trigger element fires its events from the app root. If left
    // unset, the indicator defaults to it as well, which would mark the whole app busy.
    if (!triggerEl && finalOptions.indicator === undefined) {
      finalOptions.indicator = null;
    }

    const outcome = await runRequestLifecycle({
      el: hostEl,
      root: app.root,
      prefix: 'rz:fetch',
      configDetail: { config: finalOptions },
      terminalDetail: (result) => result,
      run: async (handle) => {
        // Read from the config, since a `:config` listener can change the method or key.
        // A key that is already marked belongs to another write, and that write unmarks it.
        const key = finalOptions.abortKey;
        const marked =
          key && !isSafeMethod(finalOptions.method) && !writes.has(key) ? key : null;

        if (marked) {
          writes.add(marked);
        }

        try {
          return await sendAndRoute(hostEl, finalOptions, app, handle);
        } finally {
          if (marked) {
            writes.delete(marked);
          }
        }
      },
    });

    return outcome === PREVENTED
      ? errorResponse(finalOptions, {
          message: 'Prevented by rz:fetch:config listener',
          code: 'CANCELED',
        })
      : outcome;
  } catch (error: any) {
    err(`Error executing fetch:`, ...(triggerEl ? [triggerEl] : []), error);

    return errorResponse(options, {
      message: error.message || 'Internal error',
      code: 'INTERNAL_ERROR',
    });
  }
}

/**
 * Sends the request and routes what comes back: server-directed redirects and
 * URL changes first, then the payload to its destination. Events fire from
 * `hostEl`.
 */
async function sendAndRoute(
  hostEl: Element,
  options: ResolvedRequest,
  app: RouseApp,
  handle: LifecycleHandle,
): Promise<RouseResponse> {
  try {
    const result = await request(options, app);
    const rouseHeaders = extractRouseHeaders(ownOriginHeaders(result));

    // Settles so listeners see the terminal event, but doesn't route into a page
    // that's about to unload
    const redirect = navigableUrl(rouseHeaders.redirect);
    if (redirect) {
      handle.settle(result);
      window.location.assign(redirect);
      return result;
    }

    replacePageUrl(rouseHeaders.replaceUrl);

    if (rouseHeaders.place) {
      result.placeOverride = rouseHeaders.place;
    }
    if (rouseHeaders.deposit) {
      result.depositOverride = rouseHeaders.deposit;
    }

    handle.settle(result);

    if (result.response && result.error?.code !== 'CANCELED') {
      routePayload(app, result, 'fetch');
    }
    return result;
  } catch (error: any) {
    // If a request throws before returning, listeners would see `:start` then `:end`,
    // without a terminal `:abort`/`:success`/`:error` event in between. So settle
    // here to fulfill the lifecycle contract.
    err('Fetch failed unexpectedly.', hostEl, error);

    const fallback = errorResponse(options, {
      message: error.message || 'Internal error',
      code: 'INTERNAL_ERROR',
    });
    handle.settle(fallback);
    return fallback;
  }
}

type QueryParams = NonNullable<FetchRequest['params']>;
type RequestHeaders = NonNullable<FetchRequest['headers']>;
type Encoding = 'json' | 'urlencoded' | 'multipart';
type FormPair = [string, string | File];

/**
 * Builds the element's payload: its own field or form values, plus its `rz-send`
 * sources, which win on a shared key. GET and HEAD carry the payload as query
 * parameters. Other methods carry it as a body, encoded as declared.
 */
function resolvePayload(
  el: Element,
  submitter: HTMLElement | null,
  method: string,
  headers: RequestHeaders,
  app: RouseApp,
): Partial<FetchRequest> {
  const payload = hasDirective(el, 'send')
    ? readSend(el, app, submitter)
    : readTriggerValues(el, submitter);
  if (!payload) {
    return {};
  }

  if (method === 'GET' || method === 'HEAD') {
    return { params: toParams(toFormPairs(payload, el, false)) };
  }

  const encoding = resolveEncoding(el, submitter, headers);
  if (encoding === 'json') {
    return { body: dropFiles(payload, el) };
  }

  const pairs = toFormPairs(payload, el, encoding === 'multipart');
  if (encoding === 'urlencoded') {
    return { body: new URLSearchParams(pairs as [string, string][]) };
  }

  // A multipart Content-Type needs a boundary, and fetch only writes one when it
  // sets the header itself
  const body = new FormData();
  pairs.forEach(([key, val]) => body.append(key, val));
  return { body, headers: withoutContentType(headers) };
}

/**
 * Resolves the body encoding from its declaration: a Content-Type header, then the
 * submitter's `formenctype` and the form's `enctype`, then the native default. The
 * submitter travels in the config rather than as a header, so `formenctype` stays
 * below `rz-headers`.
 */
function resolveEncoding(
  el: Element,
  submitter: HTMLElement | null,
  headers: RequestHeaders,
): Encoding {
  const declared = declaredContentType(headers);

  if (declared) {
    const mime = declared.replace(/;.*$/s, '').trim().toLowerCase();
    if (isJsonType(mime)) {
      return 'json';
    }
    if (mime === 'multipart/form-data') {
      return 'multipart';
    }
    if (__DEV__ && mime !== 'application/x-www-form-urlencoded') {
      warn(
        `Content-Type '${declared}' isn't an encoding Rouse can build. Sending form data under it.`,
        el,
      );
    }
    return 'urlencoded';
  }

  if (!(el instanceof HTMLFormElement)) {
    return 'urlencoded';
  }

  // Both properties reflect a normalized value, so an unknown encoding reads as urlencoded
  const enctype =
    (submitter instanceof HTMLButtonElement || submitter instanceof HTMLInputElement) &&
    submitter.hasAttribute('formenctype')
      ? submitter.formEnctype
      : el.enctype;

  return enctype === 'multipart/form-data' ? 'multipart' : 'urlencoded';
}

/**
 * Reads the Content-Type the headers will send. Keys match without case, and a later
 * key wins, as it does when the headers are applied.
 */
function declaredContentType(headers: RequestHeaders): string | null {
  let type: string | null = null;
  for (const [key, val] of Object.entries(headers)) {
    if (key.toLowerCase() === 'content-type') {
      type = val;
    }
  }
  return type;
}

/** Returns `headers` with every spelling of Content-Type removed. */
function withoutContentType(headers: RequestHeaders): RequestHeaders {
  return Object.fromEntries(
    Object.entries(headers).map(([key, val]) => [
      key,
      key.toLowerCase() === 'content-type' ? null : val,
    ]),
  );
}

/**
 * Flattens a payload into form pairs. A list becomes repeated keys, and numbers and
 * booleans become strings. A nested object can't be expressed and is dropped. A file
 * survives only when `keepFiles` is set; otherwise it contributes its name, as a
 * native form without a multipart encoding does.
 */
function toFormPairs(
  payload: Record<string, unknown>,
  el: Element,
  keepFiles: boolean,
): FormPair[] {
  return Object.entries(payload).flatMap(([key, val]) =>
    (Array.isArray(val) ? val : [val]).flatMap((item): FormPair[] => {
      if (item == null) {
        return [];
      }
      if (item instanceof File) {
        if (keepFiles) {
          return [[key, item]];
        }
        if (__DEV__) {
          warn(
            `File in '${key}' needs a multipart encoding to be sent. Sending its name.`,
            el,
          );
        }
        return [[key, item.name]];
      }
      if (typeof item === 'object') {
        if (__DEV__) {
          warn(`'${key}' holds an object, which form data can't carry. Ignoring it.`, el);
        }
        return [];
      }
      return [[key, String(item)]];
    }),
  );
}

/** Groups flattened pairs into query parameters, one list per key. */
function toParams(pairs: FormPair[]): QueryParams {
  const params: Record<string, string[]> = {};
  pairs.forEach(([key, val]) => {
    params[key] ??= [];
    params[key].push(String(val));
  });
  return params;
}

/**
 * Removes files from a JSON payload, since JSON can't carry one. A removed file warns,
 * since its contents are lost. An empty unnamed file drops silently: it's what a file
 * input with nothing selected submits.
 */
function dropFiles(
  payload: Record<string, unknown>,
  el: Element,
): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(payload).flatMap(([key, val]): [string, unknown][] => {
      const items = Array.isArray(val) ? val : [val];
      const files = items.filter((item): item is File => item instanceof File);
      if (!files.length) {
        return [[key, val]];
      }

      if (__DEV__ && files.some((file) => file.name || file.size)) {
        warn(`File in '${key}' can't be sent as JSON. Ignoring it.`, el);
      }
      const rest = items.filter((item) => !(item instanceof File));
      return Array.isArray(val) && rest.length ? [[key, rest]] : [];
    }),
  );
}

/**
 * Returns the element's abort key, generating one on first use so an element can
 * never have conflicting requests in the air.
 */
function getAbortKey(el: Element): symbol {
  let key = abortKeys.get(el);

  if (!key) {
    key = Symbol();
    abortKeys.set(el, key);
  }

  return key;
}

/**
 * Extracts the server-driven flow-control headers the fetch engine acts on, from
 * `ownOriginHeaders`.
 *
 * `Rouse-Trigger` is deliberately absent: it is consumed by `runRequestLifecycle`
 * for all three request families (fetch, push, pull), not just fetch.
 */
function extractRouseHeaders(headers: Record<string, string> | null) {
  return {
    redirect: headers?.['rouse-redirect'] || null,
    place: headers?.['rouse-place'] || null,
    deposit: headers?.['rouse-deposit'] || null,
    replaceUrl: headers?.['rouse-replace-url'] || null,
  };
}

/**
 * Returns `url` resolved against the page when it's an `http:` or `https:` URL, else
 * `null`. Any other scheme is refused: navigating to `javascript:` runs script in the
 * page, and a server can echo user input into `Rouse-Redirect`. Cross-origin is allowed,
 * as for an OAuth sign-in.
 */
function navigableUrl(url: string | null): string | null {
  if (url === null) {
    return null;
  }

  try {
    const parsed = new URL(url, location.href);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.href;
    }
  } catch {
    // Warned below
  }

  if (__DEV__) {
    warn(`'Rouse-Redirect' rejected: '${url}' isn't an http(s) URL.`);
  }
  return null;
}

/**
 * Replaces the page URL with a server-directed one without adding a history entry.
 * Rejects cross-origin URLs to defend against a compromised backend.
 */
function replacePageUrl(url: string | null): void {
  if (url === null) {
    return;
  }

  try {
    if (new URL(url, location.href).origin !== location.origin) {
      if (__DEV__) {
        warn(`'Rouse-Replace-Url' rejected: cross-origin URL '${url}'.`);
      }
      return;
    }
    history.replaceState({}, '', url);
  } catch (error) {
    if (__DEV__) {
      warn(`'Rouse-Replace-Url' failed for URL '${url}'.`, error);
    }
  }
}
