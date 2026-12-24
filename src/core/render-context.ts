/*
 * Render contexts are created and read here, not in `dom/renderer.ts`, so `core/` can
 * read one without importing from `dom/`.
 *
 * A context is a view of its parent state. Reads and writes use the parent as receiver,
 * and a method is called on the state under every context (`baseState`), never on the
 * view. Calling it on the view would break `#private` fields.
 */

import { getRaw } from '../reactivity/reactive';
import type { HandlerCtx, RenderContext, RenderFrame, Scope } from '../types';
import { RENDER_FRAME } from './constants';

/**
 * Layers a render item and index over `parent`. Both are read through `item` and `index`
 * on each access, so a binding tracks them.
 */
export function createRenderContext(
  parent: Scope,
  item: () => unknown,
  index: () => number,
): RenderContext {
  const frame: RenderFrame = {
    get item() {
      return item();
    },
    get index() {
      return index();
    },
    parent,
  };

  return new Proxy(parent, {
    get: (t, k) => (k === RENDER_FRAME ? frame : Reflect.get(t, k, t)),
    set: (t, k, value) => Reflect.set(t, k, value, t),
  }) as RenderContext;
}

/** Returns the render frame of an instance context, or `undefined` for any other scope. */
export function renderFrame(scope: Scope): RenderFrame | undefined {
  return (scope as RenderContext)[RENDER_FRAME];
}

/** Returns the current render item, or `undefined` outside a render instance. */
export function renderItem(scope: Scope): unknown {
  return renderFrame(scope)?.item;
}

/** Returns the state an instance context layers over. Any other scope is returned as is. */
export function renderParent(scope: Scope): Scope {
  return renderFrame(getRaw(scope))?.parent ?? scope;
}

/** Returns the state under every render context layered on `scope`. */
export function baseState(scope: Scope): Scope {
  let state = scope;
  // `getRaw` keeps the frame lookup on reactive state from being tracked
  for (let frame; (frame = renderFrame(getRaw(state)));) {
    state = frame.parent;
  }
  return state;
}

/**
 * Snapshots the nearest render item and index for `HandlerCtx.render`. Both are `null`
 * outside a render instance.
 */
export function renderCtxOf(scope: Scope): HandlerCtx['render'] {
  const frame = renderFrame(scope);
  return frame
    ? { item: frame.item ?? null, index: frame.index }
    : { item: null, index: null };
}
