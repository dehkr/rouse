import type { DirectiveSlug } from '../types';
import { isDirectiveSlug } from './constants';

const PREFIX = 'data-rz-';

/** Returns a selector for elements with the directive, optionally limited to `tag`. */
export function directiveSelector(slug: DirectiveSlug, tag = ''): string {
  return `${tag}[${PREFIX}${slug}]`;
}

/** Matches a scope element. */
export const SCOPE_SELECTOR = directiveSelector('scope');
/** Matches a `<script>` that declares a store. */
export const STORE_SELECTOR = directiveSelector('store', 'script');

/** Returns the directive attribute value on `el`, or `null` if absent. */
export function getDirectiveValue(el: Element, slug: DirectiveSlug): string | null {
  return el.getAttribute(`${PREFIX}${slug}`);
}

/** Checks whether `el` has the given directive attribute. */
export function hasDirective(el: Element, slug: DirectiveSlug): boolean {
  return el.hasAttribute(`${PREFIX}${slug}`);
}

/** Checks whether `el` is disabled, by its own attributes or a disabled `<fieldset>`. */
export function isDisabled(el: Element): boolean {
  // `:disabled` covers controls inside a disabled `<fieldset>`. The attribute check
  // covers elements that HTML can't disable.
  return (
    el.matches(':disabled') ||
    el.hasAttribute('disabled') ||
    el.getAttribute('aria-disabled') === 'true'
  );
}

/** Returns the `data-rz-*` attribute names on `el` that don't name a directive. */
export function unknownDirectiveNames(el: Element): string[] {
  return el
    .getAttributeNames()
    .filter(
      (name) => name.startsWith(PREFIX) && !isDirectiveSlug(name.slice(PREFIX.length)),
    );
}

/**
 * Queries `el` and its descendants. Returns `[]` for an invalid selector instead of
 * throwing.
 */
export function queryTargets<T extends Element = Element>(
  el: Element,
  selector: string,
): T[] {
  try {
    const targets = Array.from(el.querySelectorAll<T>(selector));
    if (el.matches(selector)) {
      targets.unshift(el as T);
    }
    return targets;
  } catch {
    return [];
  }
}
