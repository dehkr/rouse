/*
 * Reads request config from markup: `rz-request` and `rz-headers`, layered over the app
 * config for a fetch. Sync reads the same directives from a store script through
 * `CoreApi`. Nothing here sends; the transport is `request.ts`.
 */
import type { RouseApp } from '../app';
import type { FetchRequest } from '../types';
import { getDirectiveValue } from '../core/elements';
import { warn } from '../core/diagnostics';
import { parseDirectiveValue, safeJSONParse } from '../core/parser';
import { parseTime } from '../core/timing';

/**
 * Resolves the final network configuration for a fetch by merging app-level
 * defaults with directive-driven config layers in priority order (later wins):
 *
 *   1. global defaults (`app.config.*`)
 *   2. `rz-request` and `rz-headers` on the triggering element
 *
 * Headers follow the same chain, merged separately so per-key overrides win
 * without losing unrelated header keys from earlier layers.
 *
 * A `null` `triggerEl` is a programmatic request with no originating element:
 * only the global layer applies. Push and pull do not come through here — their
 * config lives on the store.
 */
export function resolveRequestConfig(
  triggerEl: Element | null,
  app: RouseApp,
): Partial<FetchRequest> {
  const config: Partial<FetchRequest> = {
    credentials: app.config.credentials,
    timeout: app.config.timeout,
    ...(triggerEl ? readRequest(triggerEl) : {}),
  };

  config.headers = {
    ...app.config.headers,
    ...(triggerEl ? readHeaders(triggerEl) : {}),
  };

  return config;
}

/**
 * Request headers for an element. Read by the network directives. Written as key-value
 * pairs, or as an inline JSON object. A `null` value removes the header from the
 * request; an empty string is sent as is. Values that contain a comma should be
 * wrapped in quotes.
 *
 * - `data-rz-headers="Tenant: 123"`
 * - `data-rz-headers="Rouse-Request: null"`
 * - `data-rz-headers="X-Blank: ''"`
 * - `data-rz-headers="Accept: 'text/html, application/json'"`
 * - `data-rz-headers='{ "Tenant": 123 }'`
 */
export function readHeaders(el: Element): Record<string, string | null> {
  const value = getDirectiveValue(el, 'headers');
  if (!value) {
    return {};
  }

  const headers: Record<string, string | null> = {};

  // Inline JSON
  if (value.startsWith('{')) {
    try {
      for (const [k, v] of Object.entries(safeJSONParse(value) as object)) {
        headers[k] = v == null ? null : String(v);
      }
    } catch {
      if (__DEV__) {
        warn(`rz-headers: value is not valid JSON: ${value}`, el);
      }
    }
    return headers;
  }

  // Static key-value pairs
  for (const [key, val] of parseDirectiveValue(value)) {
    if (val === null) {
      if (__DEV__) {
        warn(
          `rz-headers: header '${key}' has no value. Write '${key}: <value>', or '${key}: null' to remove it.`,
          el,
        );
      }
      continue;
    }
    // Treat 'null' as the deletion sentinel, mirroring programmatic null.
    headers[key] = val === 'null' ? null : val;
  }

  return headers;
}

/** How a config value is coerced. */
type ConfigValueType = 'string' | 'boolean' | 'duration';

/**
 * Keys `rz-request` accepts, and how each value is coerced. A key outside this
 * table warns and is dropped, so a typo or a key belonging to another directive
 * can't sit in a config doing nothing.
 *
 * Deliberately narrower than `RequestInit`: adding a key later is non-breaking,
 * removing one isn't. `method` belongs in the `rz-fetch` subject, `body` and `params`
 * in `rz-send` and the URL, and `skip-interceptors` in JS, where a bypass can't
 * silently drop auth from markup.
 */
const KEYS = {
  timeout: 'duration',
  'abort-key': 'string',
  credentials: 'string',
  keepalive: 'boolean',
  redirect: 'string',
  cache: 'string',
} as const satisfies Record<string, ConfigValueType>;

/**
 * The options `rz-request` sets, by their JS names. A re-declared store script clears
 * the ones it omits.
 */
export const REQUEST_KEYS = Object.keys(KEYS).map(kebabToCamel);

/**
 * Request options written as `key: value` pairs. On a fetch trigger they configure the
 * element's `rz-fetch`. On a `<script data-rz-store>` they configure every push and
 * pull of the store.
 *
 * @example
 * <button data-rz-fetch="click: POST /save" data-rz-request="timeout: 5s, keepalive">
 */
export function readRequest(el: Element): Partial<FetchRequest> {
  const value = getDirectiveValue(el, 'request');
  if (!value) {
    return {};
  }

  const config: Record<string, any> = {};

  for (const [key, rawVal] of parseDirectiveValue(value)) {
    const type = KEYS[key as keyof typeof KEYS];

    if (!type) {
      if (__DEV__) {
        warn(
          key === 'headers' || key === 'indicator'
            ? `rz-request: '${key}' belongs on data-rz-${key}. Ignoring.`
            : key === 'method'
              ? `rz-request: 'method' belongs in the data-rz-fetch subject, as in 'click: POST /save'. Ignoring.`
              : `rz-request: unknown key '${key}'. Ignoring.`,
          el,
        );
      }
      continue;
    }

    const val = rawVal ?? '';

    if (type === 'duration') {
      // An unreadable duration stays unset, so the app's `timeout` still applies
      const ms = parseTime(val);
      if (ms !== null) {
        config[kebabToCamel(key)] = ms;
      }
      continue;
    }

    config[kebabToCamel(key)] = type === 'boolean' ? val === 'true' || val === '' : val;
  }

  return config as Partial<FetchRequest>;
}

function kebabToCamel(str: string) {
  return str.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
}
