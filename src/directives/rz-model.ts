import { effect } from 'alien-signals';
import type { RouseApp } from '../app';
import { warn } from '../core/diagnostics';
import { readBoundState, runBinding } from '../core/invoke';
import { parseTriggers } from '../core/parser';
import { writeState } from '../core/resolve';
import { dispatchTrigger } from '../dom/events';
import { getModelableValue, setModelableValue } from '../dom/updater';
import type { BindableValue, BoundDirective, Scope, TriggerDef, VoidFn } from '../types';

/** Returns the default trigger for `el`, or `null` for elements without one. */
function modelDefaultTrigger(el: Element): TriggerDef | null {
  const def = (event: string) => ({ event, options: {} });

  if (el instanceof HTMLTextAreaElement || (el as HTMLElement).isContentEditable) {
    return def('input');
  }
  if (el instanceof HTMLInputElement) {
    return el.type === 'checkbox' || el.type === 'radio' ? def('change') : def('input');
  }
  if (el instanceof HTMLSelectElement) {
    return def('change');
  }

  return null;
}

/**
 * Wires two-way binding between `el` and a state path. A bare subject uses the element's
 * default trigger, and binds nothing if the element has none.
 */
function bind(
  el: Element,
  scope: Scope,
  app: RouseApp,
  key: string,
  value: string,
): VoidFn[] {
  const subject = value || key;

  let triggers: TriggerDef[];
  if (value) {
    triggers = parseTriggers(key);
  } else {
    const def = modelDefaultTrigger(el);
    if (!def) {
      if (__DEV__) {
        warn(
          `rz-model: an explicit trigger is required when used on <${el.tagName.toLowerCase()}> (e.g., data-rz-model="input: value").`,
          el,
        );
      }
      return [];
    }
    triggers = [def];
  }

  // DOM -> State
  const action = () => writeState(subject, getModelableValue(el), scope, app.stores);

  return [
    effect(() => {
      // State -> DOM
      runBinding(el, 'model', () => {
        const state = readBoundState(subject, scope, app.stores, el, 'model');
        setModelableValue(el, state as BindableValue);
      });
    }),
    ...triggers.map((trigger) => dispatchTrigger(trigger, { el, app, action })),
  ];
}

export const rzModel = {
  slug: 'model',
  singleValue: true,
  bind,
} satisfies BoundDirective;
