import type { RouseApp } from '../app';
import { getDirectiveValue, queryTargets } from '../core/elements';
import { ITEM_PREFIX, STORE_PREFIX } from '../core/constants';
import { warn } from '../core/diagnostics';
import { parseDirectiveValue, safeJSONParse } from '../core/parser';
import { parseDataSourcePath, parseStoreRef, resolveState } from '../core/resolve';
import { isPlainObject } from '../core/serializable';
import { clone } from '../core/state';
import { resolveOwnerState } from '../dom/binder';
import {
  collectFields,
  isField,
  isFieldContainer,
  readTriggerValues,
} from '../dom/forms';
import { getRaw } from '../reactivity/reactive';
import type { Scope } from '../types';

type Payload = Record<string, unknown>;

/**
 * Collects the element's own values and its `rz-send` sources. On a shared key, a source
 * wins over the element's own values, and a later source wins over an earlier one.
 */
export function readSend(
  el: Element,
  app: RouseApp,
  submitter: HTMLElement | null = null,
): Payload {
  const scope = resolveOwnerState(el, app.root);
  const payload: Payload = { ...readTriggerValues(el, submitter) };

  for (const [entry, val] of parseDirectiveValue(getDirectiveValue(el, 'send'))) {
    if (val === null) {
      Object.assign(payload, readSource(entry, el, scope, app));
    } else if (entry === 'selector') {
      Object.assign(payload, readSelector(val, el, app));
    } else {
      if (__DEV__) {
        warn(`rz-send: unknown key '${entry}'. The only key is 'selector'.`, el);
      }
    }
  }

  return payload;
}

/** Reads one `rz-send` source written without a key. Its first character gives the type. */
function readSource(
  entry: string,
  el: Element,
  scope: Scope,
  app: RouseApp,
): Payload | null {
  const lead = entry[0];

  if (lead === '{') {
    return readJson(entry, el);
  }
  if (lead === STORE_PREFIX) {
    return parseStoreRef(entry, 'send') ? readState(entry, el, scope, app) : null;
  }
  if (lead === ITEM_PREFIX) {
    if (parseDataSourcePath(entry).namespace) {
      if (__DEV__) {
        warn(
          `rz-send: '${entry}' is render metadata, not item data. Use '~item' or a field like '~item.id'.`,
          el,
        );
      }
      return null;
    }
    return readState(entry, el, scope, app);
  }
  if (/^[A-Za-z_$]/.test(entry)) {
    return readState(entry, el, scope, app);
  }

  if (__DEV__) {
    warn(
      /^[#.[:*]/.test(entry)
        ? `rz-send: '${entry}' looks like a selector. Write 'selector: ${entry}'.`
        : `rz-send: '${entry}' is not a source.`,
      el,
    );
  }

  return null;
}

function readJson(entry: string, el: Element): Payload | null {
  try {
    return safeJSONParse(entry) as Payload;
  } catch {
    if (__DEV__) {
      warn(`rz-send: '${entry}' is not valid JSON.`, el);
    }
    return null;
  }
}

/**
 * Reads a state path. A whole store or render item, such as `@prefs` or `~item`, sends its
 * fields. Any other path sends its value under the last segment. An unset path sends nothing.
 */
function readState(
  path: string,
  el: Element,
  scope: Scope,
  app: RouseApp,
): Payload | null {
  // No warning: an unset value is valid state, as it is for the bound directives
  const value = resolveState(path, scope, app.stores);
  if (value === undefined) {
    return null;
  }

  // A snapshot keeps getters and methods off the wire
  const data = clone(getRaw(value));

  const isSource = path[0] === STORE_PREFIX || path[0] === ITEM_PREFIX;

  if (isSource && !parseDataSourcePath(path).nestedPath) {
    if (isPlainObject(data)) {
      return data;
    }
    if (__DEV__) {
      warn(`rz-send: '${path}' has no fields to send.`, el);
    }
    return null;
  }

  return { [path.slice(path.lastIndexOf('.') + 1)]: data };
}

/**
 * Collects values from the fields, forms, and fieldsets in `app.root` that match
 * `selector`. Warns for a state reference or JSON literal, which can't be a selector.
 */
function readSelector(selector: string, el: Element, app: RouseApp): Payload | null {
  if (/^[@~{]/.test(selector)) {
    if (__DEV__) {
      warn(
        `rz-send: '${selector}' isn't a selector. Write state references and JSON without 'selector:'.`,
        el,
      );
    }
    return null;
  }

  const matches = queryTargets(app.root, selector);
  if (!matches.length) {
    if (__DEV__) {
      warn(`rz-send: no elements match '${selector}'.`, el);
    }
    return null;
  }

  if (__DEV__) {
    warnUnreadable(selector, matches);
  }
  return collectFields(matches);
}

/** Warns for unnamed fields, and for matches that aren't a field, form, or fieldset. */
function warnUnreadable(selector: string, matches: Element[]): void {
  for (const match of matches) {
    if (isField(match) ? !match.name : !isFieldContainer(match)) {
      warn(
        isField(match)
          ? `rz-send: '${selector}' matched a field with no name to send its value under.`
          : `rz-send: '${selector}' matched an element that isn't a field, form, or fieldset.`,
        match,
      );
    }
  }
}
