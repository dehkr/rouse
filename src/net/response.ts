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

  if (response.status === 204 || response.status === 205) {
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
 * Reads a response body without parsing it. Rejects if the download fails, which the
 * caller handles like a `fetch` rejection.
 *
 * An empty text body reads as `''`, so an empty HTML response clears its target. Judge
 * emptiness by the body, not `Content-Length`, which a streamed response leaves out.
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
  if (kind === 'blob') {
    const blob = await response.blob();
    return blob.size ? blob : null;
  }
  return response.text();
}

/**
 * Builds a `RouseResponse` from `response` and `body`. Parses JSON, and reports HTTP and
 * parse errors on the result instead of throwing.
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

  // An HTTP error replaces a parse error, since bad JSON is usually a symptom of a server
  // crash. The parse message survives as `parseError`.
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
 * Builds an error `RouseResponse` for requests that fail before receiving an HTTP
 * response.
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
 * Returns `result.headers` if the final URL, after any redirects, is same-origin.
 * Otherwise returns `null`, so only the app's own server can direct Rouse with
 * `Rouse-*` headers.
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
