import type { RouseApp } from '../app';
import { directiveSelector, getDirectiveValue } from '../core/elements';
import { err, warn } from '../core/diagnostics';
import { parseStoreValue } from '../core/parser';
import { isPlainObject } from '../core/serializable';

const initialized = new WeakSet<HTMLScriptElement>();

/** Declares a store from a `<script data-rz-store>`, with its sync URL if it names one. */
function initialize(el: HTMLScriptElement, app: RouseApp) {
  if (initialized.has(el)) {
    return;
  }

  const parsed = parseStoreValue(getDirectiveValue(el, 'store'));
  if (!parsed) {
    if (__DEV__) {
      warn(`rz-store: value is missing or empty.`, el);
    }
    return;
  }

  const { name: storeName, url } = parsed;

  const textContent = el.textContent?.trim();

  // Errors log in production since a rejected store leaves its bindings empty with no explanation
  let state: object | undefined;
  if (textContent) {
    try {
      state = JSON.parse(textContent);
    } catch (error) {
      err(`rz-store: invalid JSON in store '${storeName}'.`, el, error);
      return;
    }
    if (!isPlainObject(state)) {
      err(`rz-store: store '${storeName}' must be a JSON object.`, el);
      return;
    }
  }

  // Only the declaring `<script>`, or one that replaces it, re-seeds an existing store
  app.stores._declare(el, storeName, state, url ? { url } : {});

  initialized.add(el);
}

// Removing the script leaves its store registered. Only `stores.remove()` removes a store.
function teardown(el: HTMLScriptElement) {
  initialized.delete(el);
}

export const rzStore = {
  selector: directiveSelector('store', 'script'),
  initialize,
  teardown,
} as const;
