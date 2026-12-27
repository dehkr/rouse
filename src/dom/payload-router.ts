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
 * In two cases, only the server can name a destination:
 * - no `triggerEl`: directives on the app root describe the root's own requests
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
  const markupEl = error ? undefined : triggerEl;
  const place = placeOverride || (markupEl && getDirectiveValue(markupEl, 'place'));
  const deposit = depositOverride || (markupEl && getDirectiveValue(markupEl, 'deposit'));

  // A response that removes an element usually has no body to classify. `Rouse-Place` is
  // enough on its own, so route it as HTML.
  const kind = data == null && placeOverride ? 'html' : payloadKind(payload);

  if (__DEV__) {
    if (kind) {
      warnMismatchedPayload(payload, kind, host);
    } else if (data != null && (place || deposit)) {
      // Without a destination, code may be reading the result, so there's no mistake
      warn(`Unsupported payload: '${data?.constructor?.name || typeof data}'.`);
    }
    if (kind === 'html' && place?.trim() === '') {
      warn(
        `rz-place: the value is empty, so nothing is placed. Name a position, as in 'innerHTML' or 'beforeend: #log'.`,
        host,
      );
    }
  }

  if (kind === 'html' && place) {
    placeHtml(app, payload, source, place);
  } else if (kind === 'json' && deposit) {
    depositJson(app, payload, source, host, deposit);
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
  place: string,
) {
  const { data, config, placeOverride } = payload;

  // `null` here is an empty response that carried `Rouse-Place`
  const content = data == null ? '' : (data as string);

  for (const { targets, position } of readPlace(
    place,
    config?.triggerEl,
    app.root,
    !!placeOverride,
  )) {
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
  deposit: string,
) {
  const { data } = payload;

  const stores = readDeposit(deposit, host, !!payload.depositOverride);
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

/** Returns the stores named by `rz-deposit`, or by `Rouse-Deposit` with `fromOverride`. */
function readDeposit(value: string, el: Element, fromOverride: boolean): string[] {
  const label = __DEV__ && fromOverride ? 'Rouse-Deposit' : undefined;

  return parseDirectiveValue(value).flatMap(([key]) => {
    const storeName = parseStoreName(key, 'deposit', el, label);
    return storeName ? [storeName] : [];
  });
}
