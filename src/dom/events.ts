/*
 * A trigger source is a trigger name that a plain `addEventListener` on the element can't
 * handle, since it needs another event, a timer, an observer, or app state. A different
 * target isn't enough, since `|window`, `|document`, and `|root` cover that. A source named
 * after a native event shadows it on every element. Filtering by page state does justify
 * a source: `page-visible` and `page-hidden` split `visibilitychange`, which the grammar
 * can't. A source that only fans out to DOM events earns a place only when the grammar
 * can't express the combination, as with `interact` under `rz-wake`'s AND.
 *
 * A source taking an argument needs its type in `TriggerSourceArgs` (plus the
 * `RequiredArgSource` exclusion if it's optional), a `fromArg` if the HTML text isn't
 * the value, and a check in `attach` that warns with both spellings.
 *
 * Sources are looked up per app, in `app._triggerSources`. Each app copies core's
 * sources from `triggerSources` at creation, and a plugin adds its own at install.
 * Nothing else writes to an app's table, so a source is either core's or one plugin's.
 */

import type { RouseApp } from '../app';
import { bindToSignal } from '../core/abort';
import { getDirectiveValue } from '../core/elements';
import { STORE_PREFIX } from '../core/constants';
import { warn } from '../core/diagnostics';
import { parseTriggers } from '../core/parser';
import { parseStoreRef } from '../core/resolve';
import { hasPlugin, needsPlugin, PLUGIN_TRIGGERS } from '../core/plugins';
import { getPathRoot } from '../core/path';
import { applyTiming, parseTime } from '../core/timing';
import type {
  ActionFn,
  EventCallback,
  ListenerOptions,
  TriggerArg,
  TriggerDef,
  TriggerDescriptor,
  TriggerModifiers,
  VoidFn,
} from '../types';
import { closestScope, getApp, isScopeAwake } from './binder';
import { compileModifiers, resolveListenerTarget } from './modifiers';

export interface TriggerContext {
  el: Element;
  app: RouseApp;
  /** The source's argument, resolved from markup or passed by the caller. */
  arg?: TriggerArg;
  options: TriggerModifiers;
  action: ActionFn;
  /**
   * Whether to cancel the element's link click, form submit, or submit button click
   * before running the action. Defaults to `false`, matching `addEventListener`. The mounted directives
   * pass `true`, since their request replaces the navigation. Any other trigger
   * cancels with the `prevent` modifier.
   */
  suppressNavigation?: boolean;
}

export type TriggerSourceHandler = (ctx: TriggerContext) => VoidFn | null;

/**
 * A trigger source in the registry. `fromArg` turns the bracketed argument from HTML into
 * the source's typed argument, and without it the text is used as written. If `fromArg`
 * returns `null`, it has reported an invalid argument and nothing attaches. If it returns
 * `undefined`, the source reports the missing argument itself.
 */
export interface TriggerSource {
  fromArg?: (arg: string, el: Element) => TriggerArg | undefined | null;
  attach: TriggerSourceHandler;
}

/** Checks whether `el` submits its form when clicked. */
function isSubmitButton(el: Element): boolean {
  if (el instanceof HTMLButtonElement) {
    return el.type === 'submit' && !!el.form;
  }
  if (el instanceof HTMLInputElement) {
    return (el.type === 'submit' || el.type === 'image') && !!el.form;
  }
  return false;
}

/** Checks for a navigating event: a link click, form submit, or submit button click. */
function isNativeNavigation(el: Element, e: Event): boolean {
  if (e.type === 'submit') {
    return el instanceof HTMLFormElement;
  }
  return e.type === 'click' && (el instanceof HTMLAnchorElement || isSubmitButton(el));
}

/**
 * Checks for a link click with a system modifier held, which the browser turns into
 * a new tab, a new window, or a download.
 */
function isModifiedLinkClick(el: Element, e: Event): boolean {
  return (
    e.type === 'click' &&
    el instanceof HTMLAnchorElement &&
    e instanceof MouseEvent &&
    (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey)
  );
}

/**
 * Attaches a DOM event listener with the parsed modifiers. `dispatchTrigger`, its only
 * caller, applies timing first. `once` is enforced manually so an event that fails a
 * modifier check doesn't disarm the listener.
 *
 * **Navigation:**
 * - `suppressNavigation` cancels a link click, form submit, or submit button click only
 *   from a listener on the element itself. A listener on `window`, `document`, `root`, or `outside` hears
 *   other elements' events, so it cancels nothing.
 * - When a link's navigation is canceled, by default or by `prevent`, a modified click
 *   still goes to the browser, unless the trigger names a system modifier.
 */
function attachListener<D = any>(
  el: Element,
  name: string,
  callback: (ev: CustomEvent<D>) => void,
  triggerOptions: TriggerModifiers,
  app: RouseApp,
  suppressNavigation: boolean,
): VoidFn {
  const { capture, once, passive, prevent, ctrl, meta, shift, alt } = triggerOptions;
  const passes = compileModifiers(el, triggerOptions);
  const target = resolveListenerTarget(el, triggerOptions, app);
  const ownsNavigation = suppressNavigation && target === el;
  const cancelsNavigation = ownsNavigation || (prevent && target === el);
  const ignoresModifiedClicks = cancelsNavigation && !(ctrl || meta || shift || alt);

  const listener = (e: Event) => {
    // Checked before the modifiers, which would apply `prevent` and `stop` to a click
    // the browser handles, and before `once`, which would disarm the trigger.
    if (ignoresModifiedClicks && isModifiedLinkClick(el, e)) {
      return;
    }
    if (!passes(e)) {
      return;
    }

    if (once) {
      cleanup();
    }
    if (ownsNavigation && isNativeNavigation(el, e)) {
      e.preventDefault();
    }
    callback(e as CustomEvent<D>);
  };

  const cleanup = () => {
    target.removeEventListener(name, listener, capture);
  };

  target.addEventListener(name, listener, { capture, passive });

  return cleanup;
}

/**
 * Attaches a listener for an event name or trigger source, backing `app.on()`. A
 * source's argument travels with its name (`{ interval: '10s' }`), never in the
 * options, which hold modifiers only. `app` is passed through so trigger sources and
 * the `root` target also work on non-element targets such as `window`.
 *
 * @example
 * app.on(el, 'click', handleClick, { debounce: 500 });
 * app.on({ interval: '10s' }, poll);
 */
export function on(
  target: EventTarget,
  event: string | TriggerDescriptor,
  callback: EventCallback<any>,
  options: ListenerOptions,
  app: RouseApp,
): VoidFn {
  const { signal, ...modifiers } = options;

  // Bail before attaching on an already-aborted signal. Otherwise the
  // listener attaches and the abort event never fires to remove it.
  if (signal?.aborted) {
    return () => {};
  }

  let name: string;
  let arg: TriggerArg | undefined;

  if (typeof event === 'string') {
    name = event.trim();

    // Trigger grammar is parsed out of directive values only
    if (__DEV__ && /\||-\[/.test(name)) {
      warn(
        `'${name}' looks like Rouse trigger syntax, which isn't parsed in app.on. Pass a trigger's argument with its name and modifiers as options: app.on({ sse: 'late' }, fn, { once: true }).`,
        target,
      );
    }
  } else {
    const keys = Object.keys(event);
    const [key] = keys;

    // An empty or multi-key object names no single trigger, so nothing binds
    if (key === undefined || keys.length > 1) {
      if (__DEV__) {
        warn(
          `app.on expected a trigger source with its argument, such as { interval: '10s' }, but got an object with ${keys.length} keys.`,
          target,
        );
      }
      return () => {};
    }

    name = key;
    arg = event[key as keyof TriggerDescriptor];
  }

  // Accept a `handleEvent` object like `addEventListener`, read per call so it can be
  // swapped. Most trigger sources fire without an event, so synthesize an undispatched
  // CustomEvent (`target` is null), matching `rz-on`. The fallback lives here because
  // network actions check whether an event exists.
  const action: ActionFn =
    typeof callback === 'function'
      ? (e?: Event) => callback(e ?? new CustomEvent(name))
      : (e?: Event) => callback.handleEvent(e ?? new CustomEvent(name));

  const cleanup = dispatchTrigger(
    { event: name, options: modifiers },
    { el: target as Element, app, arg, action },
  );

  return bindToSignal(signal, cleanup);
}

/**
 * Routes a trigger to its trigger source or a DOM listener. Applies debounce/throttle
 * once, so both paths get timing. The cleanup also cancels pending timed calls, and is
 * a no-op when the trigger's argument was invalid.
 *
 * A bracketed argument in the trigger wins over `base.arg`, which is already typed.
 */
export function dispatchTrigger(
  trigger: TriggerDef,
  base: Omit<TriggerContext, 'options'>,
): VoidFn {
  const timed = applyTiming(base.action, trigger.options);
  const action = timed ?? base.action;

  const wrapCleanup = (cleanup: VoidFn | null): VoidFn => {
    if (!timed) {
      return cleanup ?? (() => {});
    }
    return () => {
      timed.cancel();
      cleanup?.();
    };
  };

  const source = base.app._triggerSources.get(trigger.event);
  if (source) {
    let arg = base.arg;

    if (trigger.arg !== undefined) {
      const resolved = source.fromArg
        ? source.fromArg(trigger.arg, base.el)
        : trigger.arg;
      if (resolved === null) {
        return () => {};
      }
      arg = resolved;
    }

    const cleanup = attachTriggerSource(source.attach, {
      ...base,
      arg,
      options: trigger.options,
      action,
    });

    return wrapCleanup(cleanup);
  }

  // A plugin trigger without its plugin still attaches as a DOM listener, as any
  // unregistered name does, so dev and min builds behave the same. Dev adds a warning.
  if (__DEV__) {
    const plugin = PLUGIN_TRIGGERS.get(trigger.event);
    if (plugin && !hasPlugin(base.app, plugin)) {
      warn(`The '${trigger.event}' trigger ${needsPlugin(plugin)}`, base.el);
    }
  }

  const cleanup = attachListener(
    base.el,
    trigger.event,
    action,
    trigger.options,
    base.app,
    base.suppressNavigation ?? false,
  );

  return wrapCleanup(cleanup);
}

/**
 * Runs a trigger source with `once` enforced centrally, so no source hand-rolls it.
 * Teardown runs before the action, matching `attachListener`, so a throwing action
 * still detaches.
 *
 * A source can fire while it's still attaching, before its teardown exists, as with a
 * `media` query that already matches. `fired` is checked after attach to catch that.
 */
function attachTriggerSource(
  handler: TriggerSourceHandler,
  ctx: TriggerContext,
): VoidFn | null {
  if (!ctx.options.once) {
    return handler(ctx);
  }

  const action = ctx.action;
  let cleanup: VoidFn | null = null;
  let fired = false;

  ctx.action = (e?: Event) => {
    if (fired) {
      return;
    }
    fired = true;
    cleanup?.();
    action(e);
  };

  cleanup = handler(ctx);
  if (fired) {
    cleanup?.();
  }

  return cleanup;
}

/**
 * Fires `onWake` once every `rz-wake` trigger has fired. Returns a cleanup that aborts
 * pending triggers on early teardown. `triggers` is never empty: a scope without `rz-wake`
 * uses the app's `wake` config.
 */
export function attachWakeStrategies(
  el: Element,
  app: RouseApp,
  triggers: TriggerDef[],
  onWake: VoidFn,
): VoidFn {
  let pending = triggers.length;
  let isAwake = false;
  let cleanups: VoidFn[] = [];
  const teardown = () => cleanups.forEach((cleanup) => cleanup());

  // Whitespace means AND here and nowhere else. To wake on any of several signals, use a
  // trigger source that fans out behind one trigger, like `interact`.
  const satisfy = () => {
    pending--;

    if (pending === 0) {
      isAwake = true;
      teardown();
      onWake();
    }
  };

  cleanups = triggers.map((trigger) => {
    let satisfied = false;

    return dispatchTrigger(trigger, {
      el,
      app,
      action: () => {
        if (satisfied) {
          return;
        }
        satisfied = true;
        satisfy();
      },
    });
  });

  // A gate can be satisfied while it's still attaching, before its cleanup exists
  if (isAwake) {
    teardown();
  }

  return () => {
    if (!isAwake) {
      teardown();
    }
  };
}

/** Core's trigger sources, copied into each app's table at creation. */
export const triggerSources: Record<string, TriggerSource> = {
  /** Fires when the RouseApp instance is fully initialized. */
  ready: {
    attach: ({ app, action }) => {
      // Fires immediately for anything bound after the app is up, which is why there
      // isn't a separate source for "this element was just mounted".
      if (app.isReady) {
        action();
        return null;
      }

      // Only act on `rz:app:ready` from this app, not one that bubbles from a nested app
      const onReady = (e: Event) => {
        if (e.target === app.root) {
          app.root.removeEventListener('rz:app:ready', onReady);
          action(e);
        }
      };

      app.root.addEventListener('rz:app:ready', onReady);
      return () => app.root.removeEventListener('rz:app:ready', onReady);
    },
  },

  /** Fires when the nearest enclosing scope wakes. */
  wake: {
    attach: ({ el, app, action }) => {
      const scopeEl = closestScope(el, app);

      if (!scopeEl) {
        if (__DEV__) {
          warn(`The 'wake' trigger requires an enclosing scope element.`, el);
        }
        return null;
      }

      if (!getApp(scopeEl, app)) {
        return null;
      }

      // `closest` includes the element, so a scope gated on `wake` waits for itself. Keep the
      // rule uniform, without treating `wake` on a scope element as the parent scope's.
      if (__DEV__ && scopeEl === el && gatesOnWake(el)) {
        warn(`The 'wake' trigger can't be used to wake its own scope element.`, el);
      }

      // A directive mounted into a scope that connected earlier missed the event.
      // The listener still attaches, so a later reconnect fires too.
      if (isScopeAwake(scopeEl)) {
        action();
      }

      const onConnect = (e: Event) => {
        // rz:scope:connect bubbles, so a descendant scope's connect would trigger action
        if (e.target === scopeEl) {
          action(e);
        }
      };

      scopeEl.addEventListener('rz:scope:connect', onConnect);
      return () => scopeEl.removeEventListener('rz:scope:connect', onConnect);
    },
  },

  /** Fires once after a specified period (`setTimeout`). */
  timeout: { attach: (ctx) => attachTimingSource('timeout', ctx) },

  /** Fires repeatedly on a timer (`setInterval`). */
  interval: { attach: (ctx) => attachTimingSource('interval', ctx) },

  /** Fires when a media query matches, including on attach if it already does. */
  media: {
    attach: ({ el, arg: query, action }) => {
      if (typeof query !== 'string' || !query) {
        if (__DEV__) {
          warn(
            `The 'media' trigger requires a query: 'media-[(min-width: 640px)]' in HTML, or { media: '(min-width: 640px)' } from app.on.`,
            el,
          );
        }
        return null;
      }

      const mql = window.matchMedia(query);

      // An invalid query doesn't throw; it serializes to 'not all' and never matches
      if (__DEV__ && mql.media === 'not all' && query !== 'not all') {
        warn(`Invalid media query '${query}'. It will never match.`, el);
      }

      if (mql.matches) {
        action();
      }

      const changeHandler = (e: MediaQueryListEvent) => {
        if (e.matches) {
          action();
        }
      };

      mql.addEventListener('change', changeHandler);
      return () => mql.removeEventListener('change', changeHandler);
    },
  },

  /** Fires when the element intersects the viewport by at least the threshold ratio. */
  intersect: {
    fromArg: (arg) => Number.parseFloat(arg),
    attach: ({ el, arg, action }) => {
      let threshold = arg ?? 0;

      // A value outside 0–1 makes the observer constructor throw
      if (typeof threshold !== 'number' || !(threshold >= 0 && threshold <= 1)) {
        if (__DEV__) {
          warn(`Invalid intersect threshold '${arg}'. Use a number from 0 to 1.`, el);
        }
        threshold = 0;
      }

      const observer = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            // The observer reports both crossings of a threshold, and `isIntersecting` stays
            // true on the way out, so check the ratio too
            if (!entry.isIntersecting || entry.intersectionRatio < threshold) {
              continue;
            }
            action();
            break;
          }
        },
        { threshold },
      );

      observer.observe(el);
      return () => observer.disconnect();
    },
  },

  /**
   * Fires on pointer or focus interaction with the element. `pointerover` covers
   * mouse, touch, and pen. `focusin` covers keyboard.
   */
  interact: {
    attach: ({ el, action }) => {
      const events = ['pointerover', 'focusin'];
      events.forEach((evt) => el.addEventListener(evt, action, { passive: true }));

      return () => events.forEach((evt) => el.removeEventListener(evt, action));
    },
  },

  /** Fires once when the browser is idle (`requestIdleCallback`). */
  idle: {
    attach: ({ action }) => {
      if (typeof window.requestIdleCallback === 'function') {
        const id = window.requestIdleCallback(() => action());
        return () => window.cancelIdleCallback(id);
      }

      // Fallback for Safari which lacks support for `requestIdleCallback`
      const id = window.setTimeout(action, 1);
      return () => window.clearTimeout(id);
    },
  },

  /** Fires each time the page becomes visible (tab shown or window restored). */
  'page-visible': visibilitySource('visible'),

  /** Fires each time the page becomes hidden (tab switched, minimized, or closed). */
  'page-hidden': visibilitySource('hidden'),

  /**
   * Fires when app code or `rz-model` edits a store's data, once for all the writes in a
   * tick. Effects count as app code. Framework writes, such as sync responses, deposits,
   * `update()`, and `revert()`, don't fire it.
   */
  edit: {
    // The `@` store sigil is required in HTML. Without it, `undefined` leaves the source
    // to report the missing argument.
    fromArg: (arg) =>
      arg.startsWith(STORE_PREFIX) ? arg.slice(STORE_PREFIX.length) : undefined,
    attach: ({ el, app, arg: path, action }) => {
      if (typeof path !== 'string' || !path) {
        if (__DEV__) {
          warn(
            `The 'edit' trigger requires a store, e.g. 'edit-[@cart]' in HTML, or { edit: 'cart' } from app.on.`,
            el,
          );
        }
        return null;
      }

      // `@` marks a store reference in HTML only, and store names can't include it, so a
      // leading `@` from `app.on` is a mistake.
      if (path.startsWith(STORE_PREFIX)) {
        if (__DEV__) {
          warn(
            `The 'edit' trigger takes a store without '${STORE_PREFIX}' from app.on: { edit: '${path.slice(STORE_PREFIX.length)}' }.`,
            el,
          );
        }
        return null;
      }

      const ref = parseStoreRef(`${STORE_PREFIX}${path}`);
      if (!ref) {
        return null;
      }

      const rootKey = getPathRoot(ref.nestedPath);

      // Filter here, before the timed action. `debounce` forwards only the last batch's
      // roots, so filtering downstream would drop a real edit whenever a different root
      // was touched later in the same window.
      return app.stores._onEdit(ref.source, (roots) => {
        if (!rootKey || roots.has(rootKey)) {
          action();
        }
      });
    },
  },
};

/** Attaches a `timeout` or `interval` trigger source. */
function attachTimingSource(type: 'timeout' | 'interval', ctx: TriggerContext) {
  const delay = ctx.arg;

  if (delay === undefined || delay === '') {
    if (__DEV__) {
      warn(
        `The '${type}' trigger requires a delay: '${type}-[5s]' in HTML, or { ${type}: '5s' } from app.on.`,
        ctx.el,
      );
    }
    return null;
  }

  const ms = parseTime(delay);
  if (ms === null) {
    return null;
  }

  // A zero or negative `interval` would re-run every few milliseconds, which could
  // be a costly bug.
  if (type === 'interval' && ms <= 0) {
    if (__DEV__) {
      warn(
        `The 'interval' trigger needs a delay above 0, such as 'interval-[1s]' in HTML, or { interval: '1s' } from app.on.`,
        ctx.el,
      );
    }
    return null;
  }

  const setup = type === 'timeout' ? window.setTimeout : window.setInterval;
  const clear = type === 'timeout' ? window.clearTimeout : window.clearInterval;

  const id = setup(ctx.action, ms);
  return () => clear(id);
}

/** Checks if an element's own `rz-wake` includes `wake`. */
function gatesOnWake(el: Element): boolean {
  const value = getDirectiveValue(el, 'wake');
  return !!value && parseTriggers(value).some((trigger) => trigger.event === 'wake');
}

/**
 * Fires on each `visibilitychange` into `state`. Unlike `media`, it doesn't fire on attach
 * when the page already matches, so `ready page-visible` doesn't pull twice at load.
 */
function visibilitySource(state: DocumentVisibilityState): TriggerSource {
  return {
    attach: ({ action }) => {
      const onChange = (e: Event) => {
        if (document.visibilityState === state) {
          action(e);
        }
      };
      document.addEventListener('visibilitychange', onChange);
      return () => document.removeEventListener('visibilitychange', onChange);
    },
  };
}
