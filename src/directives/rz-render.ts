import type { RouseApp } from '../app';
import { warn } from '../core/diagnostics';
import { resolveBoundValue } from '../core/invoke';
import { isRenderSource, renderTemplate } from '../dom/renderer';
import type { BoundDirective, Scope, VoidFn } from '../types';
import { getDirectiveValue } from '../core/elements';

/**
 * Drives an `rz-render` template: resolves its value expression reactively and
 * hands a value getter to the render engine, which reconciles instances on every
 * change. Reads the optional `rz-key` companion for explicit reconciliation keys.
 */
function bind(
  el: Element,
  scope: Scope,
  app: RouseApp,
  key: string,
  value: string,
): VoidFn[] {
  if (!isRenderSource(el)) {
    if (__DEV__) {
      // Inside `<svg>`, the parser makes `<template>` an SVG element with live children
      warn(
        el.localName === 'template'
          ? `rz-render: a <template> inside <svg> isn't a template. Use a <defs>.`
          : `rz-render: must be placed on a <template>, or on a <defs> inside <svg>.`,
        el,
      );
    }
    return [];
  }

  const raw = value || key;
  const keyPath = readKey(el);

  return [
    renderTemplate(el, () => resolveBoundValue(raw, scope, app.stores, el, 'render'), {
      app,
      parentState: scope,
      keyPath,
    }),
  ];
}

export const rzRender = {
  slug: 'render',
  singleValue: true,
  bind,
} as const satisfies BoundDirective;

/**
 * Explicit reconciliation key for `rz-render`. Holds an item path resolved per
 * instance (e.g. `data-rz-key="id"` or `data-rz-key="user.id"`). Encouraged for any list
 * that reorders or is refetched, so instances reuse DOM by stable identity.
 * Without it, `rz-render` keys by position.
 *
 * @example
 * <template data-rz-render="@todos.items" data-rz-key="id">
 */
function readKey(el: Element): string | null {
  return getDirectiveValue(el, 'key')?.trim() || null;
}
