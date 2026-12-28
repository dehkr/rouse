/*
 * A request has one config object: each request interceptor's return is merged into it,
 * and `config.url` is the URL that's sent. Don't add `url` or `method` copies to event
 * details, or a URL parameter here, since a listener could change the copy to no effect.
 * `url` stays a string, since a `URL`'s `searchParams` would be a second query string
 * beside `params`.
 *
 * `ResolvedRequest` is the one transport type for fetch, push, and pull. The authoring
 * types, `FetchRequest` and `SyncRequest`, differ only before they reach `request()`.
 * Never parameterize `request()` or the interceptors by operation.
 *
 * `skipInterceptors` stays programmatic, since a bypass written in markup silently
 * drops what the chain adds, such as auth headers.
 *
 * An error interceptor's `resend()` runs another attempt of the same request. Attempts
 * share one `Flight`, whose controller backs the `signal` interceptors receive and holds
 * the abort-key claim until `request()` returns. The claim is made before the first
 * failure can reach the error chain and kept across attempts. Otherwise the key would
 * be free during a backoff: a newer keyed request wouldn't cancel the retries, and the
 * resend would abort that newer request. An error interceptor ends the request only by
 * returning a `resend()` result. Returning anything but an object keeps the error. A
 * falsy `error` reads as success downstream, where a fetch would route the error body
 * and a push would advance the store's baseline. A truthy primitive has no `code` or
 * `message`. Any other object replaces the error.
 *
 * A claim never aborts a write: the newer request is canceled instead. Enforce that at
 * the claim, where the key and method are final. The fetch engine's earlier drop can't
 * see a `:config` listener or interceptor change either one, and store pulls skip it.
 */

import type { RouseApp } from '../app';
import type { RequestError, ResolvedRequest, RouseResponse } from '../types';
import { invalidReason, preparePayload } from './payload';
import { errorResponse, mapCatchError, normalizeResponse, readBody } from './response';
import { err, warn } from '../core/diagnostics';
import { isSafeMethod } from '../core/constants';

/** The request holding an `abortKey`. */
interface Claim {
  controller: AbortController;
  write: boolean;
}

// Per app: an `abortKey` string written in one app must not cancel another app's requests
const abortRegistries = new WeakMap<RouseApp, Map<string | symbol, Claim>>();

/** Responses produced by `resend()`. Returning one from an error interceptor ends the request. */
const resent = new WeakSet<object>();

/** What one request keeps across its attempts. */
interface Flight {
  /** Aborted by a newer request with the same `abortKey`, or when a write already holds this request's key. */
  controller: AbortController;
  /** The app's abort-key claims. */
  registry: Map<string | symbol, Claim>;
  /** The `abortKey` this request holds, once an attempt has claimed it. */
  key?: string | symbol;
}

/**
 * Issues a network request and normalizes the outcome. Every fetch and store sync request
 * goes through here, so interceptors, serialization, `abortKey` concurrency, and
 * timeouts apply uniformly.
 *
 * `config` is the caller's object, mutated in place and carried on `response.config`.
 * The URL is read from `config.url` after the request interceptors run, so a `:config`
 * listener or an interceptor can retarget the request.
 */
export async function request<T = any>(
  config: ResolvedRequest,
  app: RouseApp,
): Promise<RouseResponse<T>> {
  const registry = abortRegistries.get(app) ?? new Map<string | symbol, Claim>();
  abortRegistries.set(app, registry);

  const flight: Flight = { controller: new AbortController(), registry };
  try {
    return await attempt<T>(config, app, flight);
  } finally {
    if (
      flight.key !== undefined &&
      registry.get(flight.key)?.controller === flight.controller
    ) {
      registry.delete(flight.key);
    }
  }
}

/**
 * Runs one attempt, from the request interceptors onward. A failure reaches the error
 * chain once, and a cancellation never does, matching `:abort` and `:error`. A throw from
 * the response or error chain rejects and settles as `INTERNAL_ERROR`, without going back
 * through the error chain.
 */
async function attempt<T>(
  config: ResolvedRequest,
  app: RouseApp,
  flight: Flight,
): Promise<RouseResponse<T>> {
  const result = await send<T>(config, app, flight);

  if (config.skipInterceptors || result.error?.code === 'CANCELED') {
    return result;
  }

  if (result.error) {
    const outcome = await runErrorInterceptors(result.error, config, app, flight);
    if (isResent(outcome)) {
      return outcome;
    }
    result.error = outcome;
    return result;
  }

  for (const fn of app._interceptors.response) {
    result.data = await fn(result.data, result.response as Response, config);
  }
  return result;
}

/**
 * Runs the request interceptors and sends the request. Interceptor, validation, and
 * network failures resolve as an error response.
 */
async function send<T>(
  config: ResolvedRequest,
  app: RouseApp,
  flight: Flight,
): Promise<RouseResponse<T>> {
  let failure: RequestError | undefined;

  if (!config.skipInterceptors) {
    try {
      // Merged rather than replaced, so every event and interceptor shares one config
      for (const fn of app._interceptors.request) {
        Object.assign(config, await fn(config));
      }
    } catch (e: unknown) {
      failure = mapCatchError(e);
    }
  }

  claimKey(config, flight);

  // A write holds the key, so don't send. An aborted signal also stops `resend()`.
  if (flight.controller.signal.aborted && flight.key === undefined) {
    return errorResponse(
      config,
      mapCatchError(flight.controller.signal.reason, 'CANCELED'),
    );
  }

  if (failure) {
    return errorResponse(config, failure);
  }

  // Checked after the request interceptors, which can change the method, body, and URL
  const invalid = invalidReason(config, app.config.baseUrl);
  if (invalid) {
    if (__DEV__) {
      warn(invalid, ...(config.triggerEl ? [config.triggerEl] : []));
    }
    return errorResponse(config, { message: invalid, code: 'INVALID_REQUEST' });
  }

  // A header value or body from runtime data can fail only in production, so report it
  let prepared: ReturnType<typeof preparePayload>;
  try {
    prepared = preparePayload(config, app.config.baseUrl);
  } catch (error: any) {
    err(
      "Request couldn't be built.",
      ...(config.triggerEl ? [config.triggerEl] : []),
      error,
    );
    return errorResponse(config, {
      message: error?.message || "Request couldn't be built",
      code: 'INVALID_REQUEST',
      original: error,
    });
  }

  const { url, init } = prepared;
  const canceled = cancelSignal(config, app, flight);
  const timeout = config.timeout ?? 0;
  const signal =
    timeout > 0 ? AbortSignal.any([canceled, AbortSignal.timeout(timeout)]) : canceled;

  let response: Response;
  let body: string | Blob | null;
  try {
    response = await fetch(url, { ...init, signal });
    // Read inside the `try`: `fetch` resolves at the headers, so a cancel, timeout, or
    // dropped connection during the download rejects here, not in `fetch`
    body = await readBody(response);
  } catch (err: unknown) {
    // Classified by signal state, not the thrown value: `fetch` rejects with the
    // signal's abort reason, which is a plain string for a replaced request
    const abortCode = canceled.aborted ? 'CANCELED' : signal.aborted ? 'TIMEOUT' : null;
    return errorResponse(config, mapCatchError(err, abortCode));
  }

  return normalizeResponse(response, body, config);
}

/**
 * Runs error interceptors in order, each receiving the previous one's result. Stops at
 * a `resend()` response, since the resent attempt already ran the chain.
 */
async function runErrorInterceptors(
  error: RequestError,
  config: ResolvedRequest,
  app: RouseApp,
  flight: Flight,
): Promise<RequestError | RouseResponse> {
  const signal = cancelSignal(config, app, flight);
  let resendSucceeded = false;

  const resend = async (): Promise<RouseResponse> => {
    const result = signal.aborted
      ? errorResponse(config, mapCatchError(signal.reason, 'CANCELED'))
      : await attempt(config, app, flight);
    resent.add(result);
    if (__DEV__) {
      resendSucceeded ||= !result.error;
    }
    return result;
  };

  for (const fn of app._interceptors.error) {
    if (__DEV__) {
      resendSucceeded = false;
    }
    const result = await fn(error, config, { resend, signal });
    if (isResent(result)) {
      return result;
    }
    // Only a discarded success warns: falling back to the first error after a failed
    // resend can be deliberate
    if (__DEV__ && resendSucceeded) {
      warn(
        "An error interceptor didn't return the successful response from 'resend()', so the request still fails. Return the result of 'resend()' to end the request with it.",
        ...(config.triggerEl ? [config.triggerEl] : []),
      );
    }
    if (typeof result !== 'object' || result === null) {
      continue;
    }
    if (__DEV__ && 'config' in result) {
      warn(
        "An error interceptor returned a response that 'resend()' didn't produce, so it's treated as the error. Return the result of 'resend()' to end the request with it.",
        ...(config.triggerEl ? [config.triggerEl] : []),
      );
    }
    error = result;
  }
  return error;
}

/**
 * Claims the request's `abortKey` on its first attempt, aborting the read that held it.
 * If a write holds the key, cancels this request instead. A resend keeps the claim, so
 * it never aborts a newer request that replaced this one.
 */
function claimKey(config: ResolvedRequest, flight: Flight) {
  const key = config.abortKey;
  if (!key || flight.key !== undefined) {
    return;
  }

  const held = flight.registry.get(key);
  if (held?.write) {
    flight.controller.abort('A write is in flight for this abort key');
    return;
  }

  held?.controller.abort('Replacement request started');
  flight.registry.set(key, {
    controller: flight.controller,
    write: !isSafeMethod(config.method),
  });
  flight.key = key;
}

/**
 * Returns a signal that aborts when a newer request with the same `abortKey` starts, when
 * the `signal` option aborts, or when the app is destroyed. It doesn't cover `timeout`.
 */
function cancelSignal(
  config: ResolvedRequest,
  app: RouseApp,
  flight: Flight,
): AbortSignal {
  return AbortSignal.any([flight.controller.signal, app._bindSignal(config.signal)]);
}

function isResent(outcome: unknown): outcome is RouseResponse {
  // `WeakSet.has` returns false for a primitive rather than throwing
  return resent.has(outcome as object);
}
