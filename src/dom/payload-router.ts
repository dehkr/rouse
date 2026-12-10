/*
 * Routing is a direct call from the code that received the payload, never a DOM event.
 * An event would let `stopPropagation()` on an ancestor block placement and deposit,
 * and would cross nested app roots, so each router would have to filter out payloads
 * that bubbled up from another app.
 */

import type { RouseApp } from '../app';
import { warn } from '../core/diagnostics';
import { isPlainObject } from '../core/serializable';
import type { RouseResponse, RoutablePayload } from '../types';
import { placeInto, readPlace } from './placer';
import { getDirectiveValue } from '../core/elements';
import { parseDirectiveValue } from '../core/parser';
import { parseStoreName } from '../core/resolve';
import { isFileType, isJsonType } from '../net/response';

/** What produced a routable payload. */
type PayloadSource = 'fetch' | 'sse';

/**
 * Routes a fetch response or stream message. HTML goes where `rz-place` or `Rouse-Place`
 * says. JSON is merge-patched into the stores in `rz-deposit` or `Rouse-Deposit`. Files,
 * and strings from a JSON response, go nowhere.
 *
 * In two cases, a payload routes only when the server names a destination:
 * - no `triggerEl`: `rz-place`'s default would replace the whole app
 * - error response: `rz-place` and `rz-deposit` describe success output only
 */
export function routePayload(
  app: RouseApp,
  payload: RoutablePayload,
  source: PayloadSource,
): void {
  const { data, error, placeOverride, depositOverride } = payload;
  const triggerEl = payload.config?.triggerEl;
  const host = triggerEl ?? app.root;
  // Without a destination the server names, only a successful payload from a trigger routes
  const routesByDefault = !error && !!triggerEl;

  // A response that removes an element usually has no body to classify. `Rouse-Place` is
  // enough on its own, so route it as HTML.
  const kind = data == null && placeOverride ? 'html' : payloadKind(payload);

  if (kind === null) {
    // An empty body has nothing to route. Any other payload warns only where it would
    // have routed, since code reading an `app.fetch` result routes nothing.
    const hasDestination = routesByDefault || !!placeOverride || !!depositOverride;
    if (__DEV__ && data != null && hasDestination) {
      warn(`Unsupported payload: '${data?.constructor?.name || typeof data}'.`);
    }
    return;
  }

  if (__DEV__) {
    warnMismatchedPayload(payload, kind, host);
  }

  if (kind === 'file') {
    return;
  }

  const override = kind === 'html' ? placeOverride : depositOverride;
  if (!override && !routesByDefault) {
    return;
  }

  if (kind === 'html') {
    placeHtml(app, payload, source, host);
  } else {
    depositJson(app, payload, source, host);
  }
}

/** Classifies a payload by the router that handles it. */
function payloadKind(payload: RoutablePayload): 'file' | 'json' | 'html' | null {
  const { data } = payload;
  if (isFileType(data)) {
    return 'file';
  }
  // The store router needs parsed objects to merge state
  if (Array.isArray(data) || isPlainObject(data)) {
    return 'json';
  }
  // A string under a JSON Content-Type is JSON data, not markup. Only a fetch
  // response carries one; a stream message string is always HTML.
  const contentType = (payload as RouseResponse).response?.headers.get('Content-Type');
  if (typeof data === 'string' && !isJsonType(contentType || '')) {
    return 'html';
  }

  return null;
}

/**
 * Warns when a server header disagrees with how the payload is routed. Each router
 * reads only its own override, so a header aimed at the other router would otherwise
 * be dropped without a trace.
 */
function warnMismatchedPayload(
  payload: RoutablePayload,
  kind: 'file' | 'json' | 'html',
  host: Element,
) {
  if (payload.placeOverride && kind !== 'html') {
    warn(
      `Rouse-Place applies only to HTML responses, but this one was routed as ${kind === 'json' ? 'JSON' : 'a file'}. Ignoring it.`,
      host,
    );
  }
  if (payload.depositOverride && kind !== 'json') {
    warn(
      `Rouse-Deposit applies only to JSON responses, but this one was routed as ${kind === 'html' ? 'HTML' : 'a file'}. Ignoring it.`,
      host,
    );
  }
}

function placeHtml(
  app: RouseApp,
  payload: RoutablePayload,
  source: PayloadSource,
  host: Element,
) {
  const { data, placeOverride } = payload;

  // `null` here is an empty response that carried `Rouse-Place`
  const content = data == null ? '' : (data as string);

  for (const { targets, position } of readPlace(host, app.root, placeOverride)) {
    targets.forEach((targetEl) =>
      placeInto(targetEl, app.root, content, position, source),
    );
  }
}

function depositJson(
  app: RouseApp,
  payload: RoutablePayload,
  operation: PayloadSource,
  host: Element,
) {
  const { data } = payload;

  const stores = readDeposit(host, payload.depositOverride);
  if (stores.length === 0) {
    return;
  }

  if (!isPlainObject(data)) {
    if (__DEV__) {
      warn('Cannot route JSON payload to a store. Expected a JSON object.', data);
    }
    return;
  }

  // Only the fetch path passes a `RouseResponse`
  const response = operation === 'fetch' ? (payload as RouseResponse) : undefined;

  stores.forEach((storeName) =>
    app.stores.deposit(storeName, data, { response, operation }),
  );
}

/**
 * Returns the stores to deposit into. `overrideValue`, from a `Rouse-Deposit` header, wins
 * over `rz-deposit`. Without either, nothing is deposited, even when `el` is a store script.
 */
function readDeposit(el: Element, overrideValue?: string | null): string[] {
  const value = overrideValue || getDirectiveValue(el, 'deposit');
  const label = __DEV__ && overrideValue ? 'Rouse-Deposit' : undefined;

  return parseDirectiveValue(value).flatMap(([key]) => {
    const storeName = parseStoreName(key, 'deposit', el, label);
    return storeName ? [storeName] : [];
  });
}
