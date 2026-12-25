/*
 * Mount order is behavior, and the same on page load as for markup added later: stores ->
 * bound directives outside the new scopes -> each new scope in document order -> mounted
 * directives -> every `connect()`.
 *
 * - Stores come first so `@store` references resolve for the rest. A store that a scope's
 *   setup creates is too late for bindings outside the scope.
 * - Mounted directives come after bindings, so `rz-model` writes before a request on the
 *   same event reads.
 * - `connect()` comes last, so an event it dispatches reaches every directive in the scan.
 *
 * Mounted directives mount one pass per directive, since mount order decides request
 * order, and tear down element by element through one selector. The mount record holds
 * cleanups, never directive objects: a removed node no longer resolves to an app.
 *
 * A new structural directive needs its own selector pass in `mountSubtree` and
 * `unmountSubtree`. Sharing another directive's pass misses elements carrying only the
 * new one, without a warning.
 *
 * One `MutationObserver` serves every app, so mutations apply in the order the DOM made
 * them: a node moved between apps is torn down before it's mounted again. Don't go back
 * to an observer per app. Observers run in creation order, so a destination app started
 * first would find the source app's records on the node and skip it. Code that reads
 * the registries synchronously (`start()`, `destroy()`, a nested app's release) flushes
 * queued mutations first.
 *
 * A removed node that's back under the same app root when the observer runs only moved,
 * and stays mounted. Every mount on the addition path must skip an element it has a
 * record for, or a moved node mounts twice. Bound directives whose owner changed are
 * released on removal and bound again on addition. A node reinserted after the observer
 * ran can't be told from a new one, so it tears down.
 */

import type { RouseApp } from '../app';
import {
  directiveSelector,
  getDirectiveValue,
  hasDirective,
  queryTargets,
  SCOPE_SELECTOR,
  STORE_SELECTOR,
  unknownDirectiveNames,
} from '../core/elements';
import { warn } from '../core/diagnostics';
import { parseTriggerSubjectPairs } from '../core/parser';
import { hasPlugin, needsPlugin, PLUGIN_DIRECTIVES } from '../core/plugins';
import { APP_ROOT_SELECTOR } from '../core/constants';
import {
  closestScope,
  getApp,
  mountGlobalBinding,
  resolveRemovedOwner,
  runCleanups,
  teardownGlobalBindings,
  boundElements,
} from './binder';
import { captureRenderDefs } from './renderer';
import {
  destroyInstance,
  initScopeElement,
  scanScopeNode,
  teardownScopeNode,
} from './scope';
import type { DirectiveSlug, MountedDirective, VoidFn } from '../types';

/** Each element's mounted directives and their cleanups, by slug. */
const mounted = new WeakMap<Element, Map<DirectiveSlug, VoidFn[]>>();
/** Store scripts already declared, so a moved script doesn't re-seed its store. */
const declaredScripts = new WeakSet<Element>();
/** Every mounted directive slug any app registered, and a selector matching any of them. */
const mountedSlugs = new Set<DirectiveSlug>();

let mountedSelector = '';

/** Adds `slug` to the selector that finds elements to tear down. */
export function addMountedSlug(slug: DirectiveSlug): void {
  if (mountedSlugs.has(slug)) {
    return;
  }
  mountedSlugs.add(slug);
  mountedSelector = [...mountedSlugs].map((s) => directiveSelector(s)).join(', ');
}

/**
 * Mounts `directive` on `el` unless it already is. Records the mount even when it
 * bound nothing, so a re-scan doesn't repeat its warnings.
 */
function mountDirective(el: Element, app: RouseApp, directive: MountedDirective) {
  const { slug } = directive;
  let record = mounted.get(el);
  if (record?.has(slug)) {
    return;
  }

  const pairs = parseTriggerSubjectPairs(getDirectiveValue(el, slug));
  if (__DEV__ && pairs.length === 0) {
    warn(`rz-${slug}: at least one trigger is required.`, el);
  }
  const cleanups = pairs.length > 0 ? directive.mount(el, app, pairs) : [];

  if (!record) {
    record = new Map();
    mounted.set(el, record);
  }
  record.set(slug, cleanups);
}

/** Runs the cleanups of every mounted directive on `el`, in mount order. */
function teardownMounted(el: Element) {
  const record = mounted.get(el);
  if (!record) {
    return;
  }
  mounted.delete(el);
  record.forEach((cleanups) => runCleanups(el, cleanups));
}

/**
 * Warns for each `data-rz-*` attribute in `root`'s subtree, root included, that isn't a
 * directive, or whose plugin isn't installed in `app`. Attributes added to elements already
 * in the page, and `<template>` content not yet inserted, aren't checked.
 */
function warnUnknownDirectives(root: Element, app: RouseApp) {
  for (const el of queryTargets(root, '*')) {
    if (!getApp(el, app)) {
      continue;
    }

    unknownDirectiveNames(el).forEach((name) =>
      warn(
        `'${name}' isn't a Rouse directive. The data-rz- prefix is reserved for directives.`,
        el,
      ),
    );
  }

  PLUGIN_DIRECTIVES.forEach((plugin, slug) => {
    if (hasPlugin(app, plugin)) {
      return;
    }
    forEachOwned(root, directiveSelector(slug), app, (el) =>
      warn(`rz-${slug}: ${needsPlugin(plugin)}`, el),
    );
  });
}

/**
 * Runs `fn` on each match of `selector` in `root`'s subtree, root included, that
 * belongs to `app`. Without `app`, runs it on every match.
 */
function forEachOwned<T extends Element>(
  root: Element,
  selector: string,
  app: RouseApp | undefined,
  fn: (el: T) => void,
) {
  for (const el of queryTargets<T>(root, selector)) {
    if (!app || getApp(el, app)) {
      fn(el);
    }
  }
}

/**
 * Sets up every scope in `root`'s subtree that belongs to `app`, and adds its connect
 * function to `connects`.
 */
function mountScopes(root: Element, app: RouseApp, connects: VoidFn[]) {
  // A `NodeIterator` is live. It reaches scopes in the rows `rz-render` adds as a scope
  // binds, and skips a host that an earlier setup removed.
  const nodes = document.createNodeIterator(root, NodeFilter.SHOW_ELEMENT);
  for (let node = nodes.nextNode(); node; node = nodes.nextNode()) {
    const el = node as HTMLElement;
    if (!el.matches(SCOPE_SELECTOR) || !getApp(el, app)) {
      continue;
    }
    // An async setup throws, which must not stop the rest of the scan
    isolate(() => {
      const connect = initScopeElement(el, app);
      if (connect) {
        connects.push(connect);
      }
    });
  }
}

/**
 * Sets up everything in `root`'s subtree, root included, that belongs to `app`. Shared by
 * `app.start()` and the observer, so a directive registered here is scanned on both paths.
 * The caller runs `connects` once its whole scan is done.
 */
function mountSubtree(root: Element, app: RouseApp, connects: VoidFn[]) {
  // Before every scan, so none of them binds or checks a `<defs>` prototype
  captureRenderDefs(root);

  if (__DEV__) {
    warnUnknownDirectives(root, app);
  }

  forEachOwned(root, STORE_SELECTOR, app, (el) => {
    if (!declaredScripts.has(el)) {
      declaredScripts.add(el);
      app.stores._declare(el);
    }
  });

  const ownerScope = closestScope(root, app);

  // Outside any scope, bound directives mount globally
  if (!ownerScope) {
    for (const el of boundElements(root)) {
      if (getApp(el, app)) {
        mountGlobalBinding(el, app);
      }
    }
  }

  // `closest` matches self, so a scope element would scan itself and double-bind.
  // `mountScopes` handles it.
  if (ownerScope && !hasDirective(root, 'scope') && getApp(ownerScope, app)) {
    scanScopeNode(ownerScope, root);
  }

  mountScopes(root, app, connects);

  for (const directive of app._mountedDirectives.values()) {
    forEachOwned(root, directiveSelector(directive.slug), app, (el) =>
      mountDirective(el, app, directive),
    );
  }
}

/** Mounts everything in `app.root`, then connects its scopes. */
export function mountApp(app: RouseApp) {
  const connects: VoidFn[] = [];
  mountSubtree(app.root, app, connects);
  connects.forEach((connect) => connect());
}

/**
 * Tears down the stores, scopes, and mounted directives in `root`'s subtree, root
 * included. With `app`, only those it owns. The removal path omits `app`, since a removed
 * node no longer resolves to one. Bound directives are left to the caller, which knows who
 * owns them.
 */
export function unmountSubtree(root: Element, app?: RouseApp) {
  // Removing a script leaves its store registered. Only `stores.remove()` removes a store.
  forEachOwned(root, STORE_SELECTOR, app, (el) => declaredScripts.delete(el));

  forEachOwned<HTMLElement>(root, SCOPE_SELECTOR, app, destroyInstance);

  if (mountedSelector) {
    forEachOwned(root, mountedSelector, app, teardownMounted);
  }
}

/**
 * Tears down what `app` set up in `root`'s subtree, root included, so a nested app can
 * mount there. Runs before the nested root is marked, while its elements still
 * resolve to `app`. Mirrors `mountSubtree`, which bound them.
 */
export function releaseSubtree(root: Element, app: RouseApp) {
  unmountSubtree(root, app);

  const ownerScope = closestScope(root, app);

  if (ownerScope && !hasDirective(root, 'scope') && getApp(ownerScope, app)) {
    teardownScopeNode(ownerScope, root);
  }

  if (!ownerScope) {
    teardownGlobalBindings(root, (el) => !!getApp(el, app));
  }
}

/** Apps whose roots the shared observer watches. */
const observedApps = new Set<RouseApp>();
const OBSERVE_OPTIONS: MutationObserverInit = { childList: true, subtree: true };
let observer: MutationObserver | undefined;

/**
 * Starts watching `app.root`. Applies the mutations already queued first, so the
 * app's first scan sees what they tore down.
 */
export function observeApp(app: RouseApp) {
  flushMutations();
  observedApps.add(app);
  observer ??= new MutationObserver(applyMutations);
  observer.observe(app.root, OBSERVE_OPTIONS);
}

/** Stops watching `app.root`, after applying the mutations already queued. */
export function unobserveApp(app: RouseApp) {
  flushMutations();
  observedApps.delete(app);
  if (!observer) {
    return;
  }
  // An observer can't stop watching one node, so it restarts on the remaining roots
  observer.disconnect();
  for (const { root } of observedApps) {
    observer.observe(root, OBSERVE_OPTIONS);
  }
}

/** Applies queued mutations now, before code that reads the binding registries. */
export function flushMutations() {
  if (observer) {
    applyMutations(observer.takeRecords());
  }
}

function applyMutations(mutations: MutationRecord[]) {
  const connects: VoidFn[] = [];

  for (const mutation of mutations) {
    for (const node of mutation.addedNodes) {
      // A subtree added and removed in the same task is reported but detached, and
      // mounting it would raise false ownership warnings.
      if (node.nodeType === Node.ELEMENT_NODE && node.isConnected) {
        mountAdded(node as Element, connects);
      }
    }

    for (const node of mutation.removedNodes) {
      if (node.nodeType !== Node.ELEMENT_NODE) {
        continue;
      }
      const el = node as Element;
      isolate(() =>
        movedWithinApp(el, mutation.target) ? rebindMoved(el) : unmountRemoved(el),
      );
    }
  }

  connects.forEach((connect) => connect());
}

/**
 * Checks whether a removed node moved within the same app root rather than leaving it.
 */
function movedWithinApp(el: Element, oldParent: Node): boolean {
  const newParent = el.parentElement;
  if (
    !newParent ||
    !el.isConnected ||
    !oldParent.isConnected ||
    oldParent.nodeType !== Node.ELEMENT_NODE
  ) {
    return false;
  }
  const appRoot = newParent.closest(APP_ROOT_SELECTOR);
  return !!appRoot && appRoot === (oldParent as Element).closest(APP_ROOT_SELECTOR);
}

/**
 * Mounts an added subtree for each app it touches: the apps whose root contains it,
 * and the apps whose root it contains, which moved with it.
 */
function mountAdded(node: Element, connects: VoidFn[]) {
  for (const app of observedApps) {
    if (app.root.contains(node)) {
      isolate(() => mountSubtree(node, app, connects));
    } else if (node.contains(app.root)) {
      isolate(() => mountSubtree(app.root, app, connects));
    }
  }
}

function unmountRemoved(removedEl: Element) {
  unmountSubtree(removedEl);
  releaseBindings(removedEl, resolveRemovedOwner(removedEl));
}

/**
 * Keeps a moved subtree mounted, and releases its bound directives if the move changed
 * their owner, so its addition binds them to the new one. A scope host or app root
 * owns its own subtree, so it always resolves to the owner it had.
 */
function rebindMoved(movedEl: Element) {
  const owner = resolveRemovedOwner(movedEl);
  const app = owner ? getApp(movedEl) : undefined;
  if (app && owner !== (closestScope(movedEl, app) ?? 'global')) {
    releaseBindings(movedEl, owner);
  }
}

/**
 * Tears down the bound directives `owner` set up in `el`'s subtree. `owner` comes from the
 * binding registries, not DOM ancestry, since a removed node may already be detached or
 * moved. A scope host's own bindings go with its instance.
 */
function releaseBindings(el: Element, owner: ReturnType<typeof resolveRemovedOwner>) {
  if (owner === 'global') {
    teardownGlobalBindings(el);
  } else if (owner && !hasDirective(el, 'scope')) {
    teardownScopeNode(owner, el);
  }
}

// Every app's mutations share one callback, so a throw while applying one must not skip
// the rest. The throw is reported as uncaught, as if each app had its own callback.
function isolate(fn: VoidFn) {
  try {
    fn();
  } catch (error) {
    reportError(error);
  }
}
