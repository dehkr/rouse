import { effect } from 'alien-signals';
import { warn } from '../core/diagnostics';
import { resolveBoundValue, runBinding } from '../core/invoke';
import {
  applyStyles,
  setStyleProperty,
  updateAttr,
  updateClass,
  updateHtml,
  updateProp,
  updateStyle,
  updateText,
} from '../dom/updater';
import type { BindableValue, BoundDirective, DirectiveSlug } from '../types';

/**
 * Creates a bound directive that calls `write` whenever the resolved value changes. A bare
 * key has an empty `value`, and the key itself is the path to resolve.
 *
 * Set `singleValue` for a directive that ignores `key`, such as `rz-text`. Otherwise
 * several segments would compete to write the element.
 */
function writerDirective(
  slug: DirectiveSlug,
  write: (el: Element, key: string, resolved: BindableValue, value: string) => void,
  options?: { singleValue?: boolean },
): BoundDirective {
  return {
    slug,
    singleValue: options?.singleValue,
    bind(el, scope, app, key, value) {
      return [
        effect(() => {
          runBinding(el, slug, () => {
            const resolved = resolveBoundValue(value || key, scope, app.stores, el, slug);
            write(el, key, resolved, value);
          });
        }),
      ];
    },
  };
}

export const rzText = writerDirective(
  'text',
  (el, _key, resolved) => updateText(el, resolved),
  { singleValue: true },
);

export const rzHtml = writerDirective(
  'html',
  (el, _key, resolved) => updateHtml(el, resolved),
  { singleValue: true },
);

export const rzProp = writerDirective('prop', (el, key, resolved) =>
  updateProp(el, key, resolved),
);

export const rzClass = writerDirective('class', (el, key, resolved, value) =>
  updateClass(el, value === '' ? resolved : { [key]: !!resolved }),
);

export const rzStyle = writerDirective('style', (el, key, resolved, value) => {
  if (value === '') {
    updateStyle(el, resolved);
  } else if (key.includes(':')) {
    applyStyles(el, key, !!resolved);
  } else {
    setStyleProperty(el, key, resolved);
  }
});

const attrWriter = writerDirective('attr', (el, key, resolved) =>
  updateAttr(el, key, resolved),
);

export const rzAttr: BoundDirective = {
  ...attrWriter,
  bind(el, scope, app, key, value) {
    // Setting either attribute would wipe classes or styles that came from the markup,
    // `rz-class`, or `rz-style`. Classes and styles have their own directives.
    const name = key.toLowerCase();
    if (name === 'class' || name === 'style') {
      if (__DEV__) {
        warn(`rz-attr: '${key}' belongs on data-rz-${name}. Ignoring.`, el);
      }
      return [];
    }
    return attrWriter.bind(el, scope, app, key, value);
  },
};
