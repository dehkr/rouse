/*
 * The request-axis contract: `:config` (cancelable), `:start`, exactly one of `:abort`,
 * `:success`, or `:error`, then `:end`. The terminal event depends on `run` calling
 * `settle`; `:end` doesn't. A throw from `run` settles as `INTERNAL_ERROR` here, so a
 * family catches only to record the failure in its own state.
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
 * destination event. Request events fire for network operations only; a write that
 * sends nothing (`update()`, a guard-dropped trigger) emits none. SSE is not a request
 * family and must not be fitted to this contract: it has no terminal.
 *
 * Indicators are counted per element rather than owned by one request. An owner token
 * would fix one element firing twice and break two triggers sharing one indicator.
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

/**
 * Tracks request counts for elements disabled by Rouse. If an element is `disabled`
 * but not in this map, it was disabled externally.
 */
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
 * if a `config` listener is canceled, otherwise the response.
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

  // A request with no trigger fires from the app root, and its `rz-disable` would
  // apply to every trigger-less fetch. A store's script is a deliberate firing element.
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

  /**
   * Classifies the settled response into exactly one terminal request-axis event:
   *
   * - `:abort` when the request was canceled
   * - `:error` for any other failure
   * - `:success` otherwise
   *
   * Then honors a `Rouse-Trigger` header by dispatching the named event with the
   * raw response as its detail. Idempotent. Affordances clear and `:end` fires even
   * when `run` never settles.
   *
   * Disabled elements are released first, so a terminal listener can focus them and a
   * `Rouse-Trigger` event can start a request from them.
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
      dispatchFrom(el, root, trigger, result);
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
    dispatchFrom(el, root, `${prefix}:end`, configDetail);
  }
}

/**
 * Determines which elements receive the `rouse-request` indicator class.
 *
 * Precedence: explicit `indicator` option -> `rz-indicator` attribute -> firing element (`el`).
 * If resolved to `null`, no indicators are returned.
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

  // Shape check instead of instanceof so cross-origin/iframe elements aren't rejected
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
 * Resolves the target elements to disable for an `rz-disable` directive on a host
 * element. Returns `[]` if the directive is missing, `[host]` for empty values, or all
 * matching elements that can be disabled for CSS selectors.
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

  // Filter out elements that don't support the native `disabled` property (e.g. <div>, <a>)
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

/**
 * Disables target elements and tracks their in-flight request count. Preserves pre-existing
 * author-disabled states by skipping elements that were disabled prior to tracking.
 */
function holdDisabled(els: Element[]): Element[] {
  const held = els.filter((el) => heldDisabled.has(el) || !el.hasAttribute('disabled'));
  held.forEach((el) => {
    bump(heldDisabled, el, 1);
    el.setAttribute('disabled', '');
  });

  return held;
}

/**
 * Releases in-flight disabled holds on target elements. Re-enables an element only when
 * its active request count reaches zero.
 */
function releaseDisabled(els: Element[]) {
  for (const el of els) {
    if (bump(heldDisabled, el, -1) === 0) {
      el.removeAttribute('disabled');
    }
  }
}

/**
 * Tracks in-flight requests per indicator element (`1` on start and `-1` on settle) so
 * overlapping requests sharing an indicator don't clear each other's request class.
 */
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
 * A CSS selector for the elements that receive the `rouse-request` class while a
 * request from the host element is in flight. Without it, the host element receives
 * the class itself. Commas belong to the selector, so `#spinner, .label` marks both.
 * Write `null` to apply it to nothing.
 *
 * @example
 * <button data-rz-fetch="click: /save" data-rz-indicator="#spinner">Save</button>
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

/**
 * Resolves the `rz-disable` directive target for an element.
 *
 * Configures which elements to disable while a request from the host element is in flight.
 * Accepts a CSS selector (e.g., `#name, #email`), or an empty string/attribute to target
 * the host element itself.
 *
 * - Elements already disabled before the request will remain disabled after it completes.
 * - `<form>` elements cannot be disabled natively; target a `<fieldset>` inside the form instead.
 *
 * @example
 * <button data-rz-fetch="click: POST /save" data-rz-disable>Save</button>
 */
function readDisable(el: Element): string | undefined {
  const value = getDirectiveValue(el, 'disable');
  if (value === null) {
    return undefined;
  }

  // An empty string names the host element
  return stripQuotes(value.trim());
}
