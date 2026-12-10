/*
 * Render-context readers live here, not in `dom/renderer.ts`, so `core/` can read a
 * render context without importing from `dom/`. The renderer only creates contexts.
 */

import { getRaw } from '../reactivity/reactive';
import type { HandlerCtx, RenderContext, RenderFrame, Scope } from '../types';
import { RENDER_FRAME } from './constants';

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
