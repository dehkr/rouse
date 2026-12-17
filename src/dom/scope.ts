/*
 * A scope's returned object is a plain API. Don't wrap it in `reactive()`: a scope
 * composes reactivity from the primitives its setup creates, and may have none.
 *
 * `ScopeCtx` holds only what a scope has and the app doesn't: `host`, `term`, and
 * `scan`, with `app` for everything else. A new app method that registers something
 * takes a `signal`, so `signal: term` ends it with the scope.
 */

import { effectScope } from 'alien-signals';
import type { RouseApp } from '../app';
import { err, fail, warn } from '../core/diagnostics';
import { untracked } from '../reactivity/reactive';
import type { ScopeCtx, ScopeSetup, VoidFn, TriggerDef } from '../types';
import { bindScope } from './binder';
import { attachWakeStrategies } from './events';
import { getDirectiveValue } from '../core/elements';
import { parseTriggers } from '../core/parser';

type ScopeHandle = ReturnType<typeof createScope>;
const instanceMap = new WeakMap<HTMLElement, ScopeHandle>();
/** Cancel functions for the `rz-wake` gates of scopes that haven't woken yet. */
const pendingWakes = new WeakMap<HTMLElement, VoidFn>();

/**
 * Initializes a scope element by resolving its setup function and attaching its `rz-wake` gate.
 */
export function initScopeElement(el: HTMLElement, app: RouseApp) {
  // A re-scan of a mounted or waiting host, such as a moved `rz-render` instance,
  // must not attach a second wake gate: the first gate's cancel would be lost.
  if (instanceMap.has(el) || pendingWakes.has(el)) {
    return;
  }

  const scopeName = readScope(el);
  if (scopeName === null) {
    return;
  }

  let setup: ScopeSetup;

  if (scopeName === '') {
    setup = () => ({});
  } else {
    const scope = app._registry.get(scopeName);
    if (!scope) {
      if (__DEV__) {
        warn(`Scope '${scopeName}' is not defined.`);
      }
      return;
    }
    setup = scope;
  }

  const strategies = readWake(el, app);

  let waked = false;
  const cancel = attachWakeStrategies(el, app, strategies, () => {
    waked = true;
    pendingWakes.delete(el);
    initScopeInstance(el, app, setup);
  });

  // A gate satisfied while attaching has nothing left to cancel
  if (!waked) {
    pendingWakes.set(el, cancel);
  }
}

/** Initializes a scope instance on `el`. */
function initScopeInstance(el: HTMLElement, app: RouseApp, setup: ScopeSetup) {
  if (instanceMap.has(el)) {
    return;
  }
  instanceMap.set(el, createScope(el, app, setup));
}

/**
 * Tears down `el`'s scope instance, or cancels its pending `rz-wake` gate, which keeps setup
 * from running on a detached host. `_destroy()` fires `rz:scope:disconnect`.
 */
export function destroyInstance(el: HTMLElement) {
  pendingWakes.get(el)?.();
  pendingWakes.delete(el);

  instanceMap.get(el)?._destroy();
  instanceMap.delete(el);
}

/** Routes a newly added node to its owning scope instance for binding. */
export function scanScopeNode(el: HTMLElement, newNode: Element) {
  instanceMap.get(el)?._scan(newNode);
}

/** Routes a removed node to its owning scope instance for teardown. */
export function teardownScopeNode(el: HTMLElement, removedNode: Element) {
  instanceMap.get(el)?._teardown(removedNode);
}

/**
 * Creates a scope instance on `el`, using separate `effectScope`s so DOM bindings
 * tear down before the setup state they read.
 */
function createScope(el: HTMLElement, app: RouseApp, setup: ScopeSetup) {
  let instance: any;
  let isDestroyed = false;
  let binding: ReturnType<typeof bindScope> | null = null;

  const cleanups: VoidFn[] = [];
  const abortCtrl = new AbortController();

  const destroy = () => {
    if (isDestroyed) {
      return;
    }
    isDestroyed = true;
    abortCtrl.abort();
    // Reverse order: DOM bindings must dispose before the state they read
    cleanups.reverse().forEach((fn) => fn());
  };

  // Untracked, or bindings made inside a caller's `effect()` would stop when it re-runs
  const scan = (node: Element) => untracked(() => binding?.scan(node));

  const context: ScopeCtx = {
    host: el,
    app,
    term: abortCtrl.signal,
    scan,
  };

  // Leave the region unbound after a failed setup, so the setup error is the only report.
  // Otherwise every directive would warn about resolving against nothing. Teardown still
  // works, and the scan that mounted the scope continues.
  let setupFailed = false;
  const stopSetupScope = effectScope(() => {
    try {
      instance = setup(context) || {};
    } catch (error) {
      err('Scope setup failed. Its directives were not bound:', el, error);
      instance = {};
      setupFailed = true;
    }
  });

  // Reject async setups. `effectScope` can't track what runs after an `await`, which would leak.
  if (instance instanceof Promise) {
    stopSetupScope();
    abortCtrl.abort();
    fail('Scope setup must be synchronous.');
  }

  cleanups.push(stopSetupScope);

  if (!setupFailed) {
    const stopBindingScope = effectScope(() => {
      // Assigned before mounting, so `scan` works from `connect()`
      binding = bindScope(el, instance, app);
      cleanups.push(binding.unbindDom);
      binding.mount();
    });

    cleanups.push(stopBindingScope);
  }

  return {
    _scan: scan,
    _teardown: (node: Element) => binding?.teardown(node),
    _destroy: destroy,
  };
}

/** Returns `el`'s `rz-scope` value, or `null` if it has none. */
function readScope(el: Element): string | null {
  return getDirectiveValue(el, 'scope');
}

/** Returns the triggers in `el`'s `rz-wake`. Without any, returns the app's `wake` config. */
function readWake(el: Element, app: RouseApp): TriggerDef[] {
  const triggers = parseTriggers(getDirectiveValue(el, 'wake'));
  return triggers.length ? triggers : app._wakeTriggers;
}
