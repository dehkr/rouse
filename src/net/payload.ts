import { fail } from '../core/diagnostics';
import type { FetchRequest } from '../types';

/** `T` when every key is a `RequestInit` field, else `never`. */
type RequestInitOnly<T> = [Exclude<keyof T, keyof RequestInit>] extends [never]
  ? T
  : never;

/** A `RequestInit` with the fields `preparePayload` always sets. */
type PreparedInit = RequestInit & {
  method: string;
  headers: Headers;
  body: BodyInit | null;
};

/**
 * Resolves a request URL against `baseUrl`, falling back to the document base.
 * A relative `baseUrl` is resolved against the document base. An absolute URL is
 * returned unchanged. Returns `null` for a URL that doesn't parse, or that uses the
 * `blob:` or `data:` scheme.
 */
export function parseRequestUrl(url: string, baseUrl: string): URL | null {
  if (/^(blob|data):/.test(url)) {
    return null;
  }

  try {
    if (/^https?:\/\//i.test(url)) {
      return new URL(url);
    }

    // Resolve a relative `baseUrl` against the document first to make it absolute
    const base = baseUrl
      ? new URL(baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`, document.baseURI)
      : document.baseURI;

    return new URL(url, base);
  } catch {
    return null;
  }
}

/** Resolves a request URL as `parseRequestUrl` does, and throws when it can't. */
export function resolveUrl(url: string, baseUrl: string): URL {
  return parseRequestUrl(url, baseUrl) ?? fail(invalidUrl(url), TypeError);
}

/** Describes a URL that `parseRequestUrl` rejects. */
export function invalidUrl(url: string): string {
  return `Invalid URL '${url}': use a path or an http(s) URL.`;
}

/**
 * Returns why a request can't be sent as written, or `null` when it can: a body on
 * GET or HEAD, or a URL that doesn't resolve.
 */
export function invalidReason(options: FetchRequest, baseUrl: string): string | null {
  const method = (options.method || 'GET').toUpperCase();

  // Rejecting beats dropping the body, which sends a different request than the one
  // written, and beats fetch's own throw, which reports as `NETWORK_ERROR`
  if (options.body != null && (method === 'GET' || method === 'HEAD')) {
    return `A ${method} request can't have a body. Pass query values as 'params', or use a method that takes a body.`;
  }

  const url = options.url as string;
  return parseRequestUrl(url, baseUrl) ? null : invalidUrl(url);
}

/**
 * Builds the URL and `RequestInit` for a request that `invalidReason` accepts. Strips
 * the Rouse-only options; `request()` adds the `signal`.
 */
export function preparePayload(
  options: FetchRequest,
  baseUrl: string,
): { url: string; init: PreparedInit } {
  const {
    url,
    headers = {},
    body,
    params,
    method = 'GET',
    signal: _signal,
    timeout: _timeout,
    abortKey: _abortKey,
    triggerEl: _triggerEl,
    indicator: _indicator,
    skipInterceptors: _skipInterceptors,
    submitter: _submitter,
    ...rest
  } = options;

  // Fails to compile when `FetchRequest` gains an option the list above doesn't strip
  const init: RequestInitOnly<typeof rest> = rest;

  const urlObj = resolveUrl(url as string, baseUrl);

  // A param replaces any value the URL already carries for its key
  if (params) {
    for (const [key, val] of Object.entries(params)) {
      if (val == null) {
        continue;
      }
      urlObj.searchParams.delete(key);
      for (const v of Array.isArray(val) ? val : [val]) {
        urlObj.searchParams.append(key, String(v));
      }
    }
  }

  const reqHeaders = new Headers();
  // Same-origin only: a custom header forces a CORS preflight, and only the app's own
  // server reads it. Compare with the page's origin, as the browser does, not `baseUrl`.
  if (urlObj.origin === location.origin) {
    reqHeaders.set('Rouse-Request', 'true');
  }
  reqHeaders.set('Accept', 'application/json, text/html, image/svg+xml, */*;q=0.8');

  // To omit a header (e.g., suppressing a framework default like Rouse-Request on a
  // same-origin request), set its value to null or undefined. An empty string is sent
  // as an empty header value. All other values, including false and 0, are sent literally.
  for (const [key, val] of Object.entries(headers)) {
    if (val == null) {
      reqHeaders.delete(key);
    } else {
      // Merge user-provided headers
      reqHeaders.set(key, String(val));
    }
  }

  // Prepare request body. Its type is a default, so a declared `Content-Type` wins.
  let finalBody: BodyInit | null = null;
  let contentType: string | null = null;

  if (body != null) {
    // Native binary/stream types and strings pass through with no default type
    if (isNativeBinaryBody(body) || typeof body === 'string') {
      finalBody = body;
    } else if (body instanceof URLSearchParams) {
      finalBody = body;
      contentType = 'application/x-www-form-urlencoded';
    } else if (typeof body === 'object') {
      finalBody = JSON.stringify(body);
      contentType = 'application/json';
    } else {
      finalBody = String(body);
      contentType = 'text/plain';
    }
  }

  if (contentType && !reqHeaders.has('Content-Type')) {
    reqHeaders.set('Content-Type', contentType);
  }

  return {
    url: urlObj.toString(),
    init: { ...init, method: method.toUpperCase(), headers: reqHeaders, body: finalBody },
  };
}

/**
 * Type guard to check for native binary/stream browser BodyInit types.
 */
function isNativeBinaryBody(body: unknown): body is BodyInit {
  return (
    body instanceof FormData ||
    body instanceof Blob || // File inherits from Blob, so this catches both
    body instanceof ArrayBuffer ||
    ArrayBuffer.isView(body) || // Catches DataView and TypedArray
    body instanceof ReadableStream
  );
}
