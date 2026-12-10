import type { RouseApp } from '../../app';
import { warn } from '../../core/diagnostics';
import { hasDirective, isDisabled } from '../../core/elements';
import type { StandaloneDirective, TriggerSubjectPair, VoidFn } from '../../types';
import { core } from '../core';
import { syncFor } from './manager';

type SyncOp = 'push' | 'pull';

export const rzPush = {
  slug: 'push',
  mount: (el, app, pairs) => bindStorePairs('push', el, app, pairs),
} as const satisfies StandaloneDirective;

export const rzPull = {
  slug: 'pull',
  mount: (el, app, pairs) => bindStorePairs('pull', el, app, pairs),
} as const satisfies StandaloneDirective;

/**
 * Binds each trigger to a push or pull of the store it names, and returns the cleanups.
 * An `edit` trigger checks for something to send when it fires.
 */
function bindStorePairs(
  op: SyncOp,
  el: Element,
  app: RouseApp,
  pairs: TriggerSubjectPair[],
): VoidFn[] {
  // The store shapes sync requests. Warn, since these attributes would be silently ignored.
  if (__DEV__ && !hasDirective(el, 'fetch') && !hasDirective(el, 'store')) {
    if (hasDirective(el, 'headers')) {
      warn(
        `rz-${op}: data-rz-headers is ignored. Set headers on the store's <script> element.`,
        el,
      );
    }
    if (hasDirective(el, 'request')) {
      warn(
        `rz-${op}: data-rz-request is ignored. Set request options on the store's <script> element.`,
        el,
      );
    }
    if (hasDirective(el, 'send')) {
      warn(`rz-${op}: data-rz-send is ignored. It only applies to rz-fetch.`, el);
    }
  }

  return pairs.flatMap(({ trigger, subject }) => {
    const storeName = resolveTarget(el, op, subject);
    if (!storeName) {
      return [];
    }

    const isEdit = trigger.event === 'edit';

    const sync = () => triggerStoreSync(op, el, app, storeName);

    // A debounced edit can settle after the value was pushed, reverted, or retyped
    // back to the baseline, so the check runs when the timer fires, not when armed.
    // It tests the store being synced, not the one an `edit` argument names.
    const fire = isEdit
      ? () => {
          // While a request is in flight, `deferPush` decides against what the server
          // will hold: `isDirty()` still compares against the pre-push baseline, so an
          // edit back to it would read clean and be lost.
          if (app.stores.status(storeName)?.syncing || app.stores.isDirty(storeName)) {
            sync();
          }
        }
      : sync;

    return [
      core.dispatchTrigger(trigger, { el, app, action: fire, suppressNavigation: true }),
    ];
  });
}

/** Resolves a push or pull subject into a store name. The subject is required. */
function resolveTarget(el: Element, op: SyncOp, subject: string | null): string | null {
  if (!subject) {
    if (__DEV__) {
      warn(
        `rz-${op}: missing store reference. Name the store, as in 'click: @cart'.`,
        el,
      );
    }
    return null;
  }

  return core.parseStoreName(subject, op, el);
}

/**
 * Dispatches a push or pull through `app.stores`, with request config from the store.
 * Skips a trigger that's gone or disabled and a store that isn't registered. While a
 * request is in flight, a pull is dropped and a push is held.
 */
function triggerStoreSync(
  op: SyncOp,
  triggerEl: Element,
  app: RouseApp,
  storeName: string,
): void {
  // A debounced or queued trigger can fire after the element is gone
  if (!triggerEl.isConnected || isDisabled(triggerEl)) {
    return;
  }

  const status = app.stores.status(storeName);
  if (!status) {
    if (__DEV__) {
      warn(`rz-${op}: store '@${storeName}' not found.`, triggerEl);
    }
    return;
  }
  if (status.syncing) {
    // A held push is sent after the current request succeeds. It re-enters here, which drops
    // it if the trigger is gone or disabled by then, and fires its events from the same element.
    if (op === 'push') {
      syncFor(app).deferPush(storeName, () =>
        triggerStoreSync(op, triggerEl, app, storeName),
      );
    }
    return;
  }

  void app.stores[op](storeName, { triggerEl });
}
