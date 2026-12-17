/*
 * The request-axis contract: `:config` (cancelable), `:start`, exactly one of `:abort`,
 * `:success`, or `:error`, then `:end`. `:end` always fires, but the terminal event
 * needs `settle`. A throw from `run` settles as `INTERNAL_ERROR` here, so a family
 * catches only to record the failure in its own state.
 *
 * `RequestLifecycleOptions` is what checks a family's details, not `dispatch`. A new
 * family needs a member there and `LifecycleEventMap` entries for all its events, or
 * the union collapses to `any` and nothing is checked, with no error. Making the options
 * generic over the prefix doesn't work: TypeScript can't reduce `dispatch`'s
 * conditional return against a type parameter.
 *
 * Across the three event axes (request, destination, connection): a destination event
 * fires only when a destination changed, so failures belong to the request axis and
 * there's no patch or place `:error`. The request's terminal event fires before any
 * destination event. A `Rouse-Trigger` event fires after them, once `run` returns, so
 * a family must apply the response inside `run`. Request events fire for network
 * operations only; a write that sends nothing (`update()`, a guard-dropped trigger)
 * emits none. SSE is not a request family and must not be fitted to this contract: it
 * has no terminal.
 *
 * Indicators are counted per element rather than owned by one request. An owner token
 * would handle one element firing twice but break two triggers sharing one indicator.
 */

import { queryTargets, getDirectiveValue } from '../core/elements';
import { err, warn } from '../core/diagnostics';
import { dispatchFrom } from '../core/dispatch';
import type {
  FetchConfigDetail,
  PushPullConfigDetail,
  PushPullResultDetail,
  RouseResponse,
} from '../types';
import { stripQuotes } from '../core/parser';
import { errorResponse, ownOriginHeaders } from './response';

export const PREVENTED = Symbol(__DEV__ ? 'rz.prevented' : '');

// `rouse-`, not `rz-`, which reads as a directive attribute. "Request", not "loading",
// since a push uploads.
const REQUEST_CLASS = 'rouse-request';

/** In-flight request count per indicator element. */
const inFlight = new WeakMap<Element, number>();

/** Tracks Rouse-held disable counts; externally disabled elements are absent. */
const heldDisabled = new WeakMap<Element, number>();

export interface LifecycleHandle {
  settle: (result: RouseResponse) => void;
}

/** Fields every request-axis family shares, independent of its detail shapes. */
interface LifecycleBase {
  el: Element;
  root: Element;
  run: (handle: LifecycleHandle) => Promise<RouseResponse>;
}

/**
 * Discriminated on `prefix` so each caller's detail objects are checked against
 * the `LifecycleEventMap` entries for the family it dispatches.
 */
type RequestLifecycleOptions = LifecycleBase &
  (
    | {
        prefix: 'rz:fetch';
        configDetail: FetchConfigDetail;
        terminalDetail: (result: RouseResponse) => RouseResponse;
      }
    | {
        prefix: 'rz:push' | 'rz:pull';
        configDetail: PushPullConfigDetail;
        terminalDetail: (result: RouseResponse) => PushPullResultDetail;
      }
  );

/**
 * Wraps a network operation in the shared request-axis lifecycle. Returns `PREVENTED`
 * if a listener cancels `:config`, otherwise the response.
 */
export async function runRequestLifecycle(
  opts: RequestLifecycleOptions,
): Promise<RouseResponse | typeof PREVENTED> {
  const { el, root, prefix, configDetail, terminalDetail, run } = opts;

  const configEvent = dispatchFrom(el, root, `${prefix}:config`, configDetail, {
    cancelable: true,
  });

  if (configEvent.defaultPrevented) {
    return PREVENTED;
  }

  // Resolved after the `:config` gate so listeners can retarget `indicator`
  const indicators = resolveIndicators(el, root, configDetail.config.indicator);

  // Ignore `rz-disable` on the app root, or it would apply to every programmatic fetch.
  // A store's script isn't the root, so its `rz-disable` still applies to push and pull.
  const disableHost = configDetail.config.triggerEl ?? (el === root ? null : el);
  const disabled = holdDisabled(resolveDisabled(disableHost, root));

  trackInFlight(indicators, 1);

  dispatchFrom(el, root, `${prefix}:start`, configDetail);

  let released = false;
  const release = () => {
    if (released) {
      return;
    }
    released = true;
    releaseDisabled(disabled);
  };

  let settled = false;
  let serverEvent: (() => void) | undefined;

  /**
   * Classifies the settled response into `:abort`, `:error`, or `:success`, and holds
   * any `Rouse-Trigger` event until `run` returns. Idempotent. Releases disabled
   * elements first so listeners can focus them or start follow-up requests.
   */
  const settle = (result: RouseResponse) => {
    if (settled) {
      return;
    }
    settled = true;
    release();

    if (result.error?.code === 'CANCELED') {
      dispatchFrom(el, root, `${prefix}:abort`, configDetail);
      return;
    }

    if (result.error) {
      dispatchFrom(el, root, `${prefix}:error`, terminalDetail(result));
      return;
    }

    dispatchFrom(el, root, `${prefix}:success`, terminalDetail(result));

    const trigger = ownOriginHeaders(result)?.['rouse-trigger'];
    if (trigger) {
      // Captured before the response is applied, since placing it can remove `el`
      const path = pathWithin(el, root);
      serverEvent = () => {
        const from = path.find((node) => root.contains(node)) ?? root;
        dispatchFrom(from, root, trigger, result);
      };
    }
  };

  try {
    return await run({ settle });
  } catch (error: any) {
    // Settled here, or a throw leaves `:start` then `:end` with no terminal between them
    err('Request failed unexpectedly.', el, error);
    const fallback = errorResponse(configDetail.config, {
      message: error?.message || 'Internal error',
      code: 'INTERNAL_ERROR',
    });
    settle(fallback);
    return fallback;
  } finally {
    trackInFlight(indicators, -1);
    release();
    // New markup the response placed binds on the observer's microtask, so it doesn't
    // hear this event. Calling `flushMutations()` first would bind it now, but would
    // also run its scope setup and `ready` requests before this request's `:end`.
    serverEvent?.();
    dispatchFrom(el, root, `${prefix}:end`, configDetail);
  }
}

/**
 * Returns `el` and its ancestors below `root`, nearest first. Empty once `el` has left `root`.
 */
function pathWithin(el: Element, root: Element): Element[] {
  if (!root.contains(el)) {
    return [];
  }
  const path: Element[] = [];
  for (let node: Element | null = el; node && node !== root; node = node.parentElement) {
    path.push(node);
  }
  return path;
}

/**
 * Resolves the elements that receive `rouse-request`.
 * Precedence: `indicator` option -> `rz-indicator` -> `el`. `null` disables it.
 */
function resolveIndicators(
  el: Element,
  root: Element,
  indicator: string | Element | null | undefined,
): Element[] {
  const resolved = indicator === undefined ? readIndicator(el) : indicator;

  if (resolved === undefined) {
    return [el];
  }
  if (resolved === null) {
    return [];
  }

  if (typeof resolved === 'string') {
    const els = queryTargets(root, resolved);
    if (__DEV__ && !els.length) {
      warn(
        `No request indicator applied. Selector '${resolved}' does not match any elements.`,
        ...(el === root ? [] : [el]),
      );
    }
    return els;
  }

  // Duck-type check, since `instanceof` rejects cross-origin and iframe elements
  if ((resolved as Partial<Element>)?.nodeType === Node.ELEMENT_NODE) {
    return [resolved];
  }

  if (__DEV__) {
    warn(
      `No request indicator applied. Expected an element, a selector, or null. Got: ${Array.isArray(resolved) ? 'array' : typeof resolved}.`,
      ...(el === root ? [] : [el]),
    );
  }

  return [];
}

/**
 * Resolves the elements named by `rz-disable` on `host`. An empty value targets `host`
 * itself. Elements that can't be disabled are skipped.
 */
function resolveDisabled(host: Element | null, root: Element): Element[] {
  if (!host) {
    return [];
  }

  const selector = readDisable(host);
  if (selector === undefined) {
    return [];
  }

  const els = selector === '' ? [host] : queryTargets(root, selector);
  if (__DEV__ && !els.length) {
    warn(`rz-disable: selector '${selector}' does not match any elements.`, host);
  }

  return els.filter((match) => {
    if ('disabled' in match) {
      return true;
    }
    if (__DEV__) {
      warn(
        `rz-disable: <${match.localName}> can't be disabled. Name a form control or a fieldset.`,
        match,
        host,
      );
    }
    return false;
  });
}

/** Disables `els` and increments hold counts, skipping externally disabled elements. */
function holdDisabled(els: Element[]): Element[] {
  const held = els.filter((el) => heldDisabled.has(el) || !el.hasAttribute('disabled'));
  held.forEach((el) => {
    bump(heldDisabled, el, 1);
    el.setAttribute('disabled', '');
  });

  return held;
}

/** Decrements hold counts and re-enables elements whose count reaches zero. */
function releaseDisabled(els: Element[]) {
  for (const el of els) {
    if (bump(heldDisabled, el, -1) === 0) {
      el.removeAttribute('disabled');
    }
  }
}

/** Counts in-flight requests per indicator, so overlapping requests don't clear each other's class. */
function trackInFlight(els: Element[], delta: 1 | -1) {
  els.forEach((el) => el.classList.toggle(REQUEST_CLASS, bump(inFlight, el, delta) > 0));
}

/** Adds `delta` to `el`'s request count and returns the new count, never below zero. */
function bump(counts: WeakMap<Element, number>, el: Element, delta: 1 | -1): number {
  const n = Math.max(0, (counts.get(el) ?? 0) + delta);
  if (n > 0) {
    counts.set(el, n);
  } else {
    counts.delete(el);
  }
  return n;
}

/**
 * Reads `rz-indicator` from `el` as one selector list, commas included. The value `null`
 * disables indicators. Returns `undefined` if absent or empty.
 */
function readIndicator(el: Element): string | null | undefined {
  const value = getDirectiveValue(el, 'indicator')?.trim();
  if (!value) {
    return undefined;
  }

  // Checked before stripping quotes, so `'null'` is still a selector
  if (value === 'null') {
    return null;
  }

  return stripQuotes(value) || undefined;
}

/** Reads `rz-disable` from `el` as one selector list. An empty value targets `el`. */
function readDisable(el: Element): string | undefined {
  const value = getDirectiveValue(el, 'disable');
  if (value === null) {
    return undefined;
  }

  return stripQuotes(value.trim());
}
