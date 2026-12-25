/*
 * A scope's returned object is a plain API. Don't wrap it in `reactive()`: a scope
 * composes reactivity from the primitives its setup creates, and may have none.
 *
 * `ScopeCtx` holds only what a scope has and the app doesn't: `host` and `term`,
 * with `app` for everything else. A new app method that registers something
 * takes a `signal`, so `signal: term` ends it with the scope.
 */

import { effectScope } from 'alien-signals';
import type { RouseApp } from '../app';
import { err, fail, warn } from '../core/diagnostics';
import type { ScopeCtx, ScopeSetup, VoidFn } from '../types';
import { bindScope } from './binder';
import { getDirectiveValue } from '../core/elements';

type ScopeHandle = ReturnType<typeof createScope>;
const instanceMap = new WeakMap<HTMLElement, ScopeHandle>();
/** Scope elements already set up or attempted, so a re-scan doesn't repeat a failed setup. */
const initialized = new WeakSet<HTMLElement>();

/**
 * Runs the setup registered for scope element `el` and binds its region. Returns a function
 * that connects the scope, for the scan to call once everything in it is attached.
 */
export function initScopeElement(el: HTMLElement, app: RouseApp): VoidFn | undefined {
  if (initialized.has(el)) {
    return;
  }
  initialized.add(el);

  const name = getDirectiveValue(el, 'scope');
  const setup: ScopeSetup | undefined = name ? app._registry.get(name) : () => ({});
  if (!setup) {
    if (__DEV__) {
      warn(`Scope '${name}' is not defined.`);
    }
    return;
  }

  const scope = createScope(el, app, setup);
  instanceMap.set(el, scope);
  return scope._connect;
}

/** Tears down `el`'s scope instance. A scope that connected fires `rz:scope:disconnect`. */
export function destroyInstance(el: HTMLElement) {
  initialized.delete(el);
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

  const context: ScopeCtx = {
    host: el,
    app,
    term: abortCtrl.signal,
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
      binding = bindScope(el, instance, app);
      cleanups.push(binding.unbindDom);
    });

    cleanups.push(stopBindingScope);
  }

  // Runs in its own effect scope, so effects created in `connect()` stop with the scope.
  // Skips a host that an earlier `connect()` in the scan removed.
  const connect = () => {
    if (binding && !isDestroyed && app.root.contains(el)) {
      cleanups.push(effectScope(binding.connect));
    }
  };

  return {
    _connect: connect,
    _scan: (node: Element) => binding?.scan(node),
    _teardown: (node: Element) => binding?.teardown(node),
    _destroy: destroy,
  };
}
