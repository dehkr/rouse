import type { AnyFn, BindableValue, DirectiveSlug, HandlerCtx, Scope } from '../types';
import { err } from './diagnostics';
import { renderCtxOf } from './render-context';
import { resolveState } from './resolve';
import type { StoreManager } from '../store';

/**
 * Invokes a resolved handler with a `HandlerCtx`, returning its result or `undefined`
 * on error/rejection (which is logged).
 */
export function invokeHandler(
  method: AnyFn,
  context: unknown,
  name: string,
  scope: Scope,
  el: Element,
  e: Event,
): unknown {
  const onError = (error: unknown) => {
    err(`Failed to execute '${name}()'.`, el, error);
    return undefined;
  };

  try {
    const args: HandlerCtx<Element> = {
      el,
      e,
      render: renderCtxOf(scope),
    };
    const result = method.call(context, args);

    // A rejection lands after this frame, where the catch below can't see it
    return typeof result?.then === 'function'
      ? (result as PromiseLike<unknown>).then(undefined, onError)
      : result;
  } catch (error) {
    return onError(error);
  }
}

/**
 * Resolves a one-way binding path, invoking functions on their holder with a synthetic
 * `rz:${slug}` event. Absent paths return `undefined` so callers clear stale content.
 */
export function resolveBoundValue(
  raw: string,
  scope: Scope,
  storeManager: StoreManager,
  el: Element,
  slug: DirectiveSlug,
): BindableValue {
  const key = raw.trim();
  const state = resolveState<unknown>(key, scope, storeManager);

  if (typeof state === 'function') {
    return invokeHandler(
      state as AnyFn,
      holderOf(key, scope, storeManager),
      key,
      scope,
      el,
      new CustomEvent(`rz:${slug}`),
    ) as BindableValue;
  }

  return state as BindableValue;
}

/**
 * Returns the receiver object for `path` (e.g., `a.b` for `a.b.fn`), defaulting to
 * `scope` for top-level names.
 */
export function holderOf(
  path: string,
  scope: Scope,
  storeManager: StoreManager,
): unknown {
  const dot = path.lastIndexOf('.');
  return dot === -1 ? scope : resolveState(path.slice(0, dot), scope, storeManager);
}
