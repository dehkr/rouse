/*
 * `config.url` is the URL that's sent, and the config is one object, with each request
 * interceptor's return merged into it. Don't add `url` or `method` copies to event
 * details, or a URL parameter here: a second copy is a value a listener can change to
 * no effect. `url` stays a string, since a `URL`'s `searchParams` would be a second
 * query string beside `params`.
 *
 * `ResolvedRequest` is the one transport type for fetch, push, and pull. The authoring
 * types (`FetchRequest`, `SyncRequest`) split above this line; never parameterize
 * `request()` or the interceptors by operation.
 *
 * `skipInterceptors` stays programmatic, since a bypass written in markup silently
 * drops what the chain adds, such as auth headers.
 *
 * An error interceptor's `resend()` runs another attempt of the same request. Attempts
 * share one `Flight`, whose controller backs the `signal` interceptors receive and holds
 * the abort-key claim until `request()` returns. The claim is made before the first
 * failure can reach the error chain and kept across attempts. Otherwise the key would
 * be free during a backoff: a newer keyed request wouldn't cancel the retries, and the
 * resend would abort that newer request. Only a `resend()` result ends the request; any
 * other return is the error.
 */
import type { RouseApp } from '../app';
import type { RequestError, ResolvedRequest, RouseResponse } from '../types';
import { invalidReason, preparePayload } from './payload';
import { errorResponse, mapCatchError, normalizeResponse, readBody } from './response';
import { warn } from '../core/diagnostics';

// Per app: an `abortKey` string written in one app must not cancel another app's requests
const abortRegistries = new WeakMap<RouseApp, Map<string | symbol, AbortController>>();

/** Responses `resend()` produced. An error interceptor that returns one ends the request. */
const resent = new WeakSet<object>();

/** What one request keeps across its attempts. */
interface Flight {
  /** Aborted by a newer request with the same `abortKey`. */
  controller: AbortController;
  /** The app's abort-key claims. */
  registry: Map<string | symbol, AbortController>;
  /** The `abortKey` this request holds, once an attempt has claimed it. */
  key?: string | symbol;
}

/**
 * Issues a network request and normalizes the outcome.
 *
 * The single path every request Rouse makes goes through: the fetch engine and
 * `StoreSync#request` both route through it, which is what makes interceptors
 * apply uniformly (`skipInterceptors` is the per-call opt-out). Handles payload
 * serialization, `abortKey` concurrency, timeouts, and response normalization.
 *
 * The URL is read from `config.url` after the request interceptors run, so a `:config`
 * listener or an interceptor can retarget the request. `config` is the caller's object,
 * mutated in place and carried on `response.config`.
 */
export async function request<T = any>(
  config: ResolvedRequest,
  app: RouseApp,
): Promise<RouseResponse<T>> {
  const registry =
    abortRegistries.get(app) ?? new Map<string | symbol, AbortController>();
  abortRegistries.set(app, registry);

  const flight: Flight = { controller: new AbortController(), registry };
  try {
    return await attempt<T>(config, app, flight);
  } finally {
    if (flight.key !== undefined && registry.get(flight.key) === flight.controller) {
      registry.delete(flight.key);
    }
  }
}

/**
 * Runs one attempt of a request, from the request interceptors on. Every failure reaches
 * the error chain here, once. A throw from the response or error chain rejects, as a
 * throw from any other callback does, so it can't rerun the chain or turn a success
 * into an error.
 */
async function attempt<T>(
  config: ResolvedRequest,
  app: RouseApp,
  flight: Flight,
): Promise<RouseResponse<T>> {
  const result = await send<T>(config, app, flight);

  if (config.skipInterceptors) {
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
 * Runs the request interceptors and sends the request. Resolves every failure as an
 * error response and never throws.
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

  const { url, init } = preparePayload(config, app.config.baseUrl);
  const canceled = cancelSignal(config, flight);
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
 * Runs the error interceptors in order, each receiving the previous one's result. Stops
 * at a `resend()` result and returns it, since the resent attempt ran the chain itself.
 */
async function runErrorInterceptors(
  error: RequestError,
  config: ResolvedRequest,
  app: RouseApp,
  flight: Flight,
): Promise<RequestError | RouseResponse> {
  const signal = cancelSignal(config, flight);

  const resend = async (): Promise<RouseResponse> => {
    const result = signal.aborted
      ? errorResponse(config, mapCatchError(signal.reason, 'CANCELED'))
      : await attempt(config, app, flight);
    resent.add(result);
    return result;
  };

  for (const fn of app._interceptors.error) {
    const result = await fn(error, config, { resend, signal });
    if (isResent(result)) {
      return result;
    }
    if (__DEV__ && result != null && typeof result === 'object' && 'config' in result) {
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
 * Claims the request's `abortKey` on its first attempt, aborting the request that held it.
 * A resend keeps the claim, so it never aborts a newer request that replaced this one.
 */
function claimKey(config: ResolvedRequest, flight: Flight) {
  const key = config.abortKey;
  if (key && flight.key === undefined) {
    flight.registry.get(key)?.abort('Replacement request started');
    flight.registry.set(key, flight.controller);
    flight.key = key;
  }
}

/**
 * Aborts when a newer request with the same `abortKey` starts or the `signal` option
 * aborts. Never aborts on `timeout`.
 */
function cancelSignal(config: ResolvedRequest, flight: Flight): AbortSignal {
  return config.signal
    ? AbortSignal.any([flight.controller.signal, config.signal])
    : flight.controller.signal;
}

function isResent(outcome: RequestError | RouseResponse): outcome is RouseResponse {
  return resent.has(outcome);
}
