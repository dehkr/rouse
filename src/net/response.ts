import type {
  CustomErrorCode,
  FetchRequest,
  RequestError,
  RouseResponse,
} from '../types';
import { warn } from '../core/diagnostics';

/** How a response body is read and parsed, by status and `Content-Type`. */
type BodyKind = 'empty' | 'stream' | 'json' | 'text' | 'blob';

function bodyKind(response: Response): BodyKind {
  const contentType = response.headers.get('Content-Type') || '';

  if (
    response.status === 204 ||
    response.status === 205 ||
    response.headers.get('Content-Length') === '0'
  ) {
    return 'empty';
  }
  if (contentType.includes('text/event-stream')) {
    return 'stream';
  }
  if (isJsonType(contentType)) {
    return 'json';
  }
  return contentType.includes('text/') || contentType.includes('xml') ? 'text' : 'blob';
}

/**
 * Reads a response body without parsing it. Rejects when the download fails, so the
 * caller classifies the failure by signal state, as it does a `fetch` rejection.
 */
export async function readBody(response: Response): Promise<string | Blob | null> {
  const kind = bodyKind(response);

  if (kind === 'stream') {
    // Reading an event stream would never finish
    void response.body?.cancel();
    return null;
  }
  if (kind === 'empty') {
    return null;
  }
  return kind === 'blob' ? response.blob() : response.text();
}

/**
 * Builds a `RouseResponse` from a response and the body `readBody` read: parses JSON
 * and flags HTTP errors. Never throws; a body that can't be parsed is a `PARSE_ERROR`.
 */
export function normalizeResponse(
  response: Response,
  body: string | Blob | null,
  config: FetchRequest,
): RouseResponse {
  const kind = bodyKind(response);
  let data: any = kind === 'json' ? null : body;
  let error: RequestError | null = null;

  if (kind === 'stream') {
    error = {
      message: 'Cannot read an event stream as a response. Open it with rz-sse.',
      code: 'PARSE_ERROR',
    };
  } else if (kind === 'json' && body) {
    try {
      data = JSON.parse(body as string);
    } catch (e) {
      error = {
        message: e instanceof Error ? e.message : String(e),
        code: 'PARSE_ERROR',
      };
    }
  }

  // HTTP errors (4xx/5xx) overwrite PARSE_ERRORs here,
  // because bad JSON is usually a symptom of a server crash.
  if (!response.ok) {
    error = {
      // HTTP/2 and HTTP/3 carry no status text
      message: response.statusText || `HTTP ${response.status}`,
      code: response.status,
      body: data ?? undefined,
      parseError: error?.code === 'PARSE_ERROR' ? error.message : undefined,
    };
  }

  return {
    data,
    error,
    response,
    headers: Object.fromEntries(response.headers.entries()),
    status: response.status,
    config,
  };
}

/**
 * Maps a thrown value to a `RequestError`. `abortCode` comes from the caller's
 * signal state; without one, the failure is a `NETWORK_ERROR`.
 */
export function mapCatchError(
  error: unknown,
  abortCode: 'CANCELED' | 'TIMEOUT' | null = null,
): RequestError {
  const code: CustomErrorCode = abortCode ?? 'NETWORK_ERROR';

  const message =
    code === 'TIMEOUT'
      ? 'Request timed out'
      : code === 'CANCELED'
        ? 'Request canceled'
        : (error instanceof Error && error.message) || 'Network error';

  return { message, code, original: error };
}

/**
 * Builds a response that carries only `error`, for a request that doesn't receive
 * an HTTP response.
 */
export function errorResponse(config: FetchRequest, error: RequestError): RouseResponse {
  return {
    data: null,
    error,
    response: null,
    headers: null,
    status: null,
    config,
  };
}

/**
 * Returns the response headers when the app's own origin sent them, else `null`. Only
 * that server can direct Rouse with `Rouse-*` headers, as only it is sent
 * `Rouse-Request`. Compares the final URL, after any redirect.
 */
export function ownOriginHeaders(result: RouseResponse): Record<string, string> | null {
  const { response, headers } = result;
  if (!response || !headers) {
    return null;
  }
  if (response.url && new URL(response.url).origin === location.origin) {
    return headers;
  }
  if (__DEV__ && Object.keys(headers).some((name) => name.startsWith('rouse-'))) {
    warn(`Ignoring Rouse-* headers from a cross-origin response: '${response.url}'.`);
  }
  return null;
}

export function isJsonType(val: string) {
  return val.includes('application/json') || val.includes('+json');
}

export function isFileType(data: unknown) {
  return data instanceof Blob || data instanceof ArrayBuffer;
}
