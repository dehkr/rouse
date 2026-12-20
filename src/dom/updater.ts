import { warn } from '../core/diagnostics';
import { parseDeclarations } from '../core/parser';
import type { BindableValue } from '../types';

/** Last markup written by `updateHtml`, compared instead of re-reading the DOM. */
const prevHtml = new WeakMap<Element, string>();
/** Last class string written by `updateClass`, so the next write can remove it. */
const prevClasses = new WeakMap<Element, string>();
/** Property names written by `updateStyle`, so the next write clears exactly those. */
const prevStyles = new WeakMap<Element, string[]>();
/** Properties already reported, so each `rz-prop` failure warns once. */
const warnedProps = new WeakMap<Element, Set<string>>();

/** Converts camelCase style keys to kebab-case, passing CSS custom properties through. */
const toKebab = (k: string) =>
  k.startsWith('--') ? k : k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

const WS = /\s+/;

/**
 * Writes text content, skipping the write when it already matches.
 *
 * Unlike `updateHtml` this compares the live DOM rather than a cache, since the
 * user may write here too. Don't unify the two: a cache here breaks the caret guard.
 */
export function updateText(el: Element, value: BindableValue) {
  setStringValue(el, 'textContent', value);
}

/**
 * Replaces markup, skipping the write when it already matches.
 *
 * Compares against the last written value, since reading `innerHTML` would serialize the
 * whole subtree on every update.
 */
export function updateHtml(el: Element, value: BindableValue) {
  const htmlVal = String(value ?? '');
  if (prevHtml.get(el) === htmlVal) {
    return;
  }

  prevHtml.set(el, htmlVal);
  el.innerHTML = htmlVal;
}

/**
 * Writes a value into a form control or contenteditable, dispatching on element type.
 * Text-like inputs write only when the value differs, so the caret doesn't jump.
 */
export function setModelableValue(el: Element, value: BindableValue) {
  if (!(el instanceof HTMLElement)) {
    return;
  }

  if (el.isContentEditable) {
    setStringValue(el, 'innerText', value);
    return;
  }

  if (el instanceof HTMLInputElement) {
    if (el.type === 'checkbox') {
      el.checked = !!value;
    } else if (el.type === 'radio') {
      el.checked = el.value === String(value);
    } else {
      setStringValue(el, 'value', value);
    }
    return;
  }

  if (el instanceof HTMLSelectElement) {
    if (el.multiple && Array.isArray(value)) {
      const vals = new Set(value.map(String));
      for (const opt of el.options) {
        opt.selected = vals.has(opt.value);
      }
    } else {
      el.value = value == null ? '' : String(value);
    }
    return;
  }

  if (el instanceof HTMLTextAreaElement) {
    setStringValue(el, 'value', value);
    return;
  }

  // Custom or form elements that expose a `value` property
  if ('value' in el) {
    el.value = value;
  }
}

/**
 * Reads the current value from a form control or contenteditable. A checkbox gives a
 * boolean and a multi-select an array. Number and range inputs give a number, or
 * `undefined` when empty.
 */
export function getModelableValue(el: Element): BindableValue {
  if (!(el instanceof HTMLElement)) {
    return;
  }

  if (el.isContentEditable) {
    return el.innerText;
  }

  if (el instanceof HTMLInputElement) {
    if (el.type === 'checkbox') {
      return el.checked;
    }
    if (el.type === 'number' || el.type === 'range') {
      return Number.isNaN(el.valueAsNumber) ? undefined : el.valueAsNumber;
    }
    return el.value;
  }

  if (el instanceof HTMLSelectElement) {
    return el.multiple ? Array.from(el.selectedOptions).map((o) => o.value) : el.value;
  }

  // Custom or form elements that expose a `value` property
  return 'value' in el ? (el.value as BindableValue) : undefined;
}

/**
 * Applies a class binding. An object adds or removes each key by its truthiness. A string,
 * or an array of class names without its falsy entries, replaces the classes the previous
 * one added, leaving other classes in place.
 */
export function updateClass(el: Element, value: BindableValue) {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    for (const [cls, active] of Object.entries(value)) {
      const classes = cls.trim().split(WS).filter(Boolean);

      if (classes.length > 0) {
        if (active) {
          el.classList.add(...classes);
        } else {
          el.classList.remove(...classes);
        }
      }
    }
  } else {
    // Falsy entries are dropped, so `[isActive && 'active']` doesn't add `false`
    const newClass = (
      Array.isArray(value) ? value.filter(Boolean).join(' ') : String(value ?? '')
    ).trim();
    const oldClass = prevClasses.get(el);

    if (oldClass) {
      el.classList.remove(...oldClass.split(WS));
    }

    if (newClass) {
      el.classList.add(...newClass.split(WS));
      prevClasses.set(el, newClass);
    } else {
      prevClasses.delete(el);
    }
  }
}

/** Sets or removes each property declared in `decl`, leaving other properties intact. */
export function applyStyles(el: Element, decl: string, active: boolean) {
  if (!canBeStyled(el)) {
    return;
  }

  for (const [prop, value] of parseDeclarations(decl)) {
    if (active) {
      el.style.setProperty(prop, value);
    } else {
      el.style.removeProperty(prop);
    }
  }
}

/** Sets one CSS property to `value`, or removes it for `false`, `null`, or `undefined`. */
export function setStyleProperty(el: Element, prop: string, value: BindableValue) {
  if (!canBeStyled(el)) {
    return;
  }

  // `false` removes, matching `rz-attr`. Written as a string, it's an invalid value the
  // browser rejects without a warning, which would leave the old value in place.
  if (value === false || value == null) {
    el.style.removeProperty(prop);
  } else {
    el.style.setProperty(prop, String(value));
  }
}

/**
 * Applies a style binding from either an object or a declaration string.
 *
 * Clears properties the previous call wrote first so keys dropped between updates don't
 * linger. Both forms route through `setProperty`, so custom properties work in each.
 * Assigning `el.style[prop] = ''` silently fails for kebab-case and custom properties.
 */
export function updateStyle(el: Element, value: BindableValue) {
  if (!canBeStyled(el)) {
    return;
  }

  for (const prop of prevStyles.get(el) ?? []) {
    el.style.removeProperty(prop);
  }

  const entries: Array<[string, string]> =
    value && typeof value === 'object'
      ? Object.entries(value)
          .filter(([, v]) => v !== false && v != null)
          .map(([k, v]) => [toKebab(k), String(v)])
      : parseDeclarations(String(value ?? ''));

  for (const [prop, v] of entries) {
    el.style.setProperty(prop, v);
  }

  if (entries.length) {
    prevStyles.set(
      el,
      entries.map(([prop]) => prop),
    );
  } else {
    prevStyles.delete(el);
  }
}

/**
 * Writes an attribute. `false`, `null`, and `undefined` remove it. `true` sets an empty
 * string, as boolean HTML attributes are written.
 *
 * `aria-*` attributes are enumerated rather than boolean, and an empty or missing value
 * reads as unset or `false`. Their booleans are written as `'true'` and `'false'`.
 */
export function updateAttr(el: Element, attr: string, value: BindableValue) {
  if (typeof value === 'boolean' && attr.toLowerCase().startsWith('aria-')) {
    el.setAttribute(attr, String(value));
  } else if (value === false || value == null) {
    el.removeAttribute(attr);
  } else {
    el.setAttribute(attr, value === true ? '' : String(value));
  }
}

/**
 * Assigns a value to an element property. A read-only property, or one without a setter,
 * doesn't throw, and dev builds warn once about it.
 */
export function updateProp(el: Element, name: string, value: BindableValue) {
  if (Reflect.set(el, name, value)) {
    return;
  }
  if (__DEV__) {
    warnPropOnce(el, name);
  }
}

/** Deduplicates `rz-prop` repeat warnings per element and property. */
function warnPropOnce(el: Element, name: string): void {
  let seen = warnedProps.get(el);
  if (!seen) {
    seen = new Set();
    warnedProps.set(el, seen);
  }
  if (seen.has(name)) {
    return;
  }
  seen.add(name);
  warn(`rz-prop: cannot set property '${name}'. It is read-only or has no setter.`, el);
}

/** Checks whether `el` exposes `style`. Duck-typed, so HTML, SVG, and MathML qualify. */
function canBeStyled(el: Element): el is Element & ElementCSSInlineStyle {
  return 'style' in el;
}

/**
 * Writes a string property only when it differs. The user may be editing it too, as in a
 * contenteditable or focused input. Comparing with the live DOM and skipping redundant
 * writes keeps the caret from jumping.
 */
function setStringValue<K extends string>(
  el: Record<K, string | null>,
  prop: K,
  value: BindableValue,
) {
  const strVal = String(value ?? '');
  if (el[prop] !== strVal) {
    el[prop] = strVal;
  }
}
