/*
 * A bound element is owned by its nearest `rz-scope`, or mounts globally against
 * `EMPTY_SCOPE`. Ownership is found with `closest()` when a node is added. On removal it's
 * read from `scopeBindings`, since the node may already be detached or moved. Keep that
 * asymmetry. A leak here means a cleanup never ran, so the fix is to resolve the owner
 * correctly. Making `elementCleanups` weak wouldn't help.
 *
 * `resolveOwnerState` restates the ownership rule for `rz-send`, so a new ownership
 * boundary must be added to it, `boundElements`, and `closestScope`. A nested app's root
 * is such a boundary: a scope above it belongs to another app.
 *
 * A scope on an `rz-render` instance root owns that element, not the instance. Any scope
 * inside an instance binds against its own state with the instance's `~item` layered on.
 *
 * A bound directive whose key is its subject needs `singleValue: true`. Without it,
 * `a, b` binds twice on one element and the last effect to run wins, with no warning.
 */

import { effectScope } from 'alien-signals';
import type { RouseApp } from '../app';
import { directiveSelector, getDirectiveValue, SCOPE_SELECTOR } from '../core/elements';
import { APP_ROOT_SELECTOR } from '../core/constants';
import { err, warn } from '../core/diagnostics';
import { dispatchFrom } from '../core/dispatch';
import { parseDirectiveValue } from '../core/parser';
import { createRenderContext, renderFrame } from '../core/render-context';
import { EMPTY_SCOPE } from '../core/resolve';
import type { BoundDirective, Scope, VoidFn } from '../types';

/** Tracks cleanups for globally mounted directives. */
const globalBindings = new WeakMap<Element, VoidFn[]>();
/** Maps scope-bound elements to their owning scope root. */
const scopeBindings = new WeakMap<Element, HTMLElement>();
/** Maps `rz-render` instance roots to their render context. */
const renderOwned = new WeakMap<Element, Scope>();
/** Maps awake scope elements (subtree bound, `connect` hook run) to their bound state. */
const awakeScopes = new WeakMap<Element, Scope>();
/** Maps app roots to their attached `RouseApp` instance. */
const appInstances = new WeakMap<Element, RouseApp>();

const APP_ROOT_ATTR = 'data-rouse-app';

let boundDirectiveList: readonly BoundDirective[] = [];
let boundSelector = '';

/** Marks `root` as the app root of `app` so `getApp` resolves its descendants. */
export function attachApp(root: HTMLElement, app: RouseApp): void {
  root.setAttribute(APP_ROOT_ATTR, '');
  appInstances.set(root, app);
}

/** Unmarks `root`, after which `getApp` no longer resolves its descendants. */
export function detachApp(root: HTMLElement): void {
  root.removeAttribute(APP_ROOT_ATTR);
  appInstances.delete(root);
}

/** Returns the app attached to `root` itself, without searching ancestors. */
export function appAt(root: Element): RouseApp | undefined {
  return appInstances.get(root);
}

/**
 * Returns the app owning `el`, found through its nearest app root. With `expected`,
 * returns `undefined` when the owner is a different app, which keeps scan sites out
 * of nested apps.
 */
export function getApp(el: Element, expected?: RouseApp): RouseApp | undefined {
  const root = el.closest(APP_ROOT_SELECTOR);
  if (!root) {
    if (__DEV__) {
      warn('Element is not inside an app instance.', el);
    }
    return undefined;
  }

  const found = appInstances.get(root);

  // Nested app elements are skipped silently when an outer app scans its subtree
  if (expected && found !== expected) {
    return undefined;
  }

  return found;
}

/**
 * Resolves the nearest enclosing scope element for `el` within `app`, ignoring scopes
 * belonging to outer apps.
 */
export function closestScope(el: Element, app: RouseApp): HTMLElement | null {
  const scopeEl = el.closest<HTMLElement>(SCOPE_SELECTOR);
  return scopeEl && app.root.contains(scopeEl) ? scopeEl : null;
}

/** Checks whether a scope element is awake. */
export function isScopeAwake(el: Element): boolean {
  return awakeScopes.has(el);
}

/** Sets the bound directives to scan for. `app.ts` calls it once, at module load. */
export function registerBoundDirectives(directives: readonly BoundDirective[]): void {
  boundDirectiveList = directives;
  boundSelector = directives
    .map((directive) => directiveSelector(directive.slug))
    .join(', ');
}

/** Marks `el` as the root of an `rz-render` instance subtree. */
export function markRenderOwned(el: Element, ctx: Scope): void {
  renderOwned.set(el, ctx);
}

/** Releases `el` when its `rz-render` instance tears down. */
export function unmarkRenderOwned(el: Element): void {
  renderOwned.delete(el);
}

/**
 * Layers the item of the `rz-render` instance enclosing `scopeEl` over `state`. Returns
 * `state` as is outside an instance.
 */
function withRenderItem(state: Scope, scopeEl: Element, root: Element): Scope {
  for (let node: Element | null = scopeEl; node; node = node.parentElement) {
    const ctx = renderOwned.get(node);
    if (ctx) {
      const frame = renderFrame(ctx)!;
      return createRenderContext(
        state,
        () => frame.item,
        () => frame.index,
      );
    }
    if (node === root) {
      break;
    }
  }

  return state;
}

/**
 * Returns the state `el` binds against: the nearest scope or render context within `root`.
 * With neither, or with a scope that isn't awake, only an enclosing instance's `~item`
 * resolves.
 */
export function resolveOwnerState(el: Element, root: Element): Scope {
  for (let node: Element | null = el; node; node = node.parentElement) {
    // Before the render check: a scope on an instance root owns that element
    if (node.matches(SCOPE_SELECTOR)) {
      return awakeScopes.get(node) ?? withRenderItem(EMPTY_SCOPE, node, root);
    }
    const ctx = renderOwned.get(node);
    if (ctx) {
      return ctx;
    }
    if (node === root) {
      break;
    }
  }

  return EMPTY_SCOPE;
}

/**
 * Attaches all bound directives on `el` and returns their cleanups. A binding that throws is
 * reported, and the rest still bind.
 */
export function bindDirectives(el: Element, scope: Scope, app: RouseApp): VoidFn[] {
  return boundDirectiveList.flatMap((directive) => {
    const value = getDirectiveValue(el, directive.slug);

    // An empty value is a valid bare directive
    if (value === null) {
      return [];
    }

    const parsed = parseDirectiveValue(value);

    if (directive.singleValue && parsed.length > 1) {
      if (__DEV__) {
        warn(
          `rz-${directive.slug}: accepts a single value, but received ${parsed.length}. Ignoring extra values.`,
          el,
        );
      }
      parsed.length = 1;
    }

    return parsed.flatMap(([key, val]) => {
      let cleanups: VoidFn[] | undefined;
      // An effect that throws on creation stays subscribed but returns no stop function.
      // The scope owns it, so teardown can still stop it.
      const stop = effectScope(() => {
        // A throw here would lose the cleanups of everything bound so far
        try {
          cleanups = directive.bind(el, scope, app, key, val ?? '');
        } catch (error) {
          err(`rz-${directive.slug}: binding failed.`, el, error);
        }
      });
      return cleanups ?? [stop];
    });
  });
}

/**
 * Yields `root` and each element in its subtree carrying a bound directive, in document
 * order. Lazy, so a caller can stop early. Skips three boundaries so ownership stays
 * correct:
 *
 * - nested `rz-scope` subtrees, owned by their own scope
 * - nested app roots, owned by their own app
 * - `rz-render` instance subtrees, bound by the render engine with item context
 *
 * A scope `root` yields nothing by default. Pass `acceptScopeRoot` to include it, while
 * still skipping nested scopes.
 */
export function* boundElements(
  root: Element,
  options?: { acceptScopeRoot?: boolean },
): Generator<Element> {
  if (!options?.acceptScopeRoot && root.matches(SCOPE_SELECTOR)) {
    return;
  }

  // Render-owned subtrees are bound by `rz-render` itself with item context. A scope on
  // an instance root binds its own.
  if (renderOwned.has(root) && !root.matches(SCOPE_SELECTOR)) {
    return;
  }

  if (root.matches(boundSelector)) {
    yield root;
  }

  const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT, {
    acceptNode(node) {
      const el = node as Element;
      if (
        el.matches(SCOPE_SELECTOR) ||
        el.matches(APP_ROOT_SELECTOR) ||
        renderOwned.has(el)
      ) {
        return NodeFilter.FILTER_REJECT;
      }

      return el.matches(boundSelector)
        ? NodeFilter.FILTER_ACCEPT
        : NodeFilter.FILTER_SKIP;
    },
  });

  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    yield node as Element;
  }
}

/** Mounts bound directives globally on `el`, resolving state against stores. */
export function mountGlobalBinding(el: Element, app: RouseApp): void {
  if (globalBindings.has(el)) {
    return;
  }
  // Recorded even when empty so re-scans don't rebind or repeat warnings
  globalBindings.set(el, bindDirectives(el, EMPTY_SCOPE, app));
}

/**
 * Tears down global bindings in `root`'s subtree. `owns`, if given, limits this to the
 * elements it accepts.
 */
export function teardownGlobalBindings(
  root: Element,
  owns?: (el: Element) => boolean,
): void {
  for (const el of boundElements(root)) {
    if (owns && !owns(el)) {
      continue;
    }

    runRegistered(globalBindings, el);
  }
}

/**
 * Resolves the owner of a removed subtree:
 *
 * - the scope root, for a subtree a scope bound
 * - `'global'`, for a subtree bound globally
 * - `null`, for a subtree with no bindings, so the caller can skip a second walk
 *
 * Tries the element itself first, since the walk skips a scope root. Then stops at
 * the first bound descendant either registry knows: all share the same owner.
 */
export function resolveRemovedOwner(el: Element): HTMLElement | 'global' | null {
  const direct = scopeBindings.get(el);
  if (direct) {
    return direct;
  }

  for (const boundEl of boundElements(el)) {
    const owner = scopeBindings.get(boundEl);
    if (owner) {
      return owner;
    }
    if (globalBindings.has(boundEl)) {
      return 'global';
    }
  }

  return null;
}

/** Runs each cleanup in `cleanups`, isolating errors so remaining cleanups still run. */
export function runCleanups(el: Element, cleanups: VoidFn[]): void {
  for (const cleanup of cleanups) {
    try {
      cleanup();
    } catch (error) {
      err('Directive cleanup failed.', el, error);
    }
  }
}

/**
 * Removes `el`'s entry from `registry` and runs its cleanups. Removing first keeps a
 * cleanup that reaches `el` again from running the entry twice.
 */
function runRegistered(
  registry: Map<Element, VoidFn[]> | WeakMap<Element, VoidFn[]>,
  el: Element,
): void {
  const cleanups = registry.get(el);
  if (cleanups) {
    registry.delete(el);
    runCleanups(el, cleanups);
  }
}

/**
 * Invokes a scope lifecycle hook, isolating a throw so the surrounding mount or
 * teardown still completes.
 */
function runHook(instance: Scope, name: 'connect' | 'disconnect', root: Element): void {
  const hook = instance[name];
  if (typeof hook !== 'function') {
    return;
  }

  try {
    hook.call(instance);
  } catch (error) {
    err(`Scope hook '${name}()' failed.`, root, error);
  }
}

/**
 * Binds a scope instance to its DOM subtree: scans and binds directives, runs the `connect`
 * hook, and dispatches `rz:scope:connect`. Returns the scope's DOM lifecycle handle:
 *
 * - `scan(el)`: bind directives on a newly added node within the scope.
 * - `teardown(el)`: run cleanups for a removed node and its subtree.
 * - `unbindDom()`: run all cleanups, then `disconnect` and `rz:scope:disconnect`.
 */
export function bindScope(root: HTMLElement, instance: Scope, app: RouseApp) {
  const elementCleanups = new Map<Element, VoidFn[]>();
  const state = withRenderItem(instance, root, app.root);

  function runCleanup(el: Element) {
    // Only this scope's elements: a removed subtree can hold a nested scope's
    if (elementCleanups.has(el)) {
      scopeBindings.delete(el);
      runRegistered(elementCleanups, el);
    }
  }

  function bindNode(el: Element) {
    // The observer can reach an element twice: through its parent's mount and again
    // through its own mutation record.
    if (elementCleanups.has(el)) {
      return;
    }
    // Kept even when empty so re-scans don't rebind and removals resolve the owner.
    const cleanups: VoidFn[] = [];
    elementCleanups.set(el, cleanups);
    scopeBindings.set(el, root);
    cleanups.push(...bindDirectives(el, state, app));
  }

  function scan(startEl: Element) {
    const owner = startEl.closest(SCOPE_SELECTOR);
    if (!owner || owner !== root) {
      return;
    }
    // Markup added inside a nested app's root belongs to that app
    if (startEl.closest(APP_ROOT_SELECTOR) !== app.root) {
      return;
    }

    for (const el of boundElements(startEl, { acceptScopeRoot: startEl === root })) {
      bindNode(el);
    }
  }

  function teardown(removedEl: Element) {
    runCleanup(removedEl);

    const walker = document.createTreeWalker(removedEl, NodeFilter.SHOW_ELEMENT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      runCleanup(node as Element);
    }
  }

  scan(root);

  runHook(instance, 'connect', root);

  // Mark before dispatch: an `rz:scope:connect` listener that swaps in DOM triggers a
  // scan, and `rz-wake` inside it must find an awake scope.
  awakeScopes.set(root, state);

  dispatchFrom(root, app.root, 'rz:scope:connect', { instance, host: root });

  function unbindDom() {
    for (const el of elementCleanups.keys()) {
      runCleanup(el);
    }
    runHook(instance, 'disconnect', root);
    awakeScopes.delete(root);
    dispatchFrom(root, app.root, 'rz:scope:disconnect', { instance, host: root });
  }

  return { unbindDom, scan, teardown };
}
