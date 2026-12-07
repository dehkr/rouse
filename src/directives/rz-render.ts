import type { RouseApp } from '../app';
import { warn } from '../core/diagnostics';
import { resolveBoundValue } from '../core/invoke';
import { isRenderSource, renderTemplate } from '../dom/renderer';
import type { BoundDirective, Scope, VoidFn } from '../types';
import { getDirectiveValue } from '../core/elements';

/**
 * Drives an `rz-render` template by passing a reactive value getter and optional
 * `rz-key` path to the renderer.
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
 * Reads the optional `rz-key` item path for stable instance identity (defaults to
 * positional keying when absent).
 */
function readKey(el: Element): string | null {
  return getDirectiveValue(el, 'key')?.trim() || null;
}
