import type { AnyFn, BindableValue, DirectiveSlug, HandlerCtx, Scope } from '../types';
import { err } from './diagnostics';
import { baseState, renderCtxOf } from './render-context';
import { resolveState } from './resolve';
import type { StoreManager } from '../store';

/**
 * Invokes a handler with a `HandlerCtx` and returns its result. A throw or rejection is
 * logged and yields `undefined`.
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

    // The `catch` below can't see a rejection, which arrives after this function returns
    return typeof result?.then === 'function'
      ? (result as PromiseLike<unknown>).then(undefined, onError)
      : result;
  } catch (error) {
    return onError(error);
  }
}

/**
 * Runs `fn` for a binding on `el`. A throw is logged and yields `undefined`, since letting it
 * escape an effect would make alien-signals drop every effect queued after it and leave
 * their bindings stale.
 */
export function runBinding<T>(
  el: Element,
  slug: DirectiveSlug,
  fn: () => T,
): T | undefined {
  try {
    return fn();
  } catch (error) {
    err(`rz-${slug}: binding failed.`, el, error);
    return undefined;
  }
}

/**
 * Resolves a one-way binding path. A function is called with its containing object as
 * `this` and a synthetic `rz:${slug}` event. An absent path or a getter that throws returns
 * `undefined`, so callers clear stale content.
 */
export function resolveBoundValue(
  raw: string,
  scope: Scope,
  storeManager: StoreManager,
  el: Element,
  slug: DirectiveSlug,
): BindableValue {
  const key = raw.trim();
  const state = runBinding(el, slug, () =>
    resolveState<unknown>(key, scope, storeManager),
  );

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
 * Returns the object to call `path` on, such as `a.b` for `a.b.fn`. A name without a dot
 * is called on the scope, even from inside an `rz-render` instance.
 */
export function holderOf(
  path: string,
  scope: Scope,
  storeManager: StoreManager,
): unknown {
  const dot = path.lastIndexOf('.');
  return dot === -1
    ? baseState(scope)
    : resolveState(path.slice(0, dot), scope, storeManager);
}
