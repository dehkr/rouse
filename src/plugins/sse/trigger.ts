/*
 * `sse-[name]` hears messages as the bubbling `rz:sse:message` event, so a listener
 * that stops its propagation between the stream's element and the trigger silences
 * the trigger. Payload routing is a direct call and doesn't share this weakness.
 * Moving the source to a direct subscription needs its own design. The source relies
 * on bubbling, since an element hears its descendants' streams and `|root` hears every
 * stream in the app.
 */

import { warn } from '../../core/diagnostics';
import type { TriggerSource } from '../../dom/events';
import type { SseMessageDetail } from '../../types';
import { core } from '../core';
import { subscribeNamed } from './engine';

/**
 * Fires on a stream message with the named event: `sse-[cart-updated]`. Listens on
 * the element, which hears its own stream and its descendants'. `|root` widens it to
 * every stream in the app. The name is subscribed on every stream, since an
 * `EventSource` delivers a named event only to a listener for it.
 */
export const sseSource: TriggerSource = {
  attach: ({ el, app, arg: name, options, action }) => {
    if (typeof name !== 'string' || !name) {
      if (__DEV__) {
        warn(
          `The 'sse' trigger requires an event name: 'sse-[cart-updated]' in HTML, or { sse: 'cart-updated' } from app.on.`,
          el,
        );
      }
      return null;
    }

    subscribeNamed(name);

    // The element is the default so one stream's `done` can't fire another stream's
    // `rz-close`. Don't move it to the root. The name is filtered from the detail, since an
    // `rz:sse:${name}` event would collide with the connection events.
    // Only a listen target applies. `outside` is ignored like any other modifier a source
    // doesn't support, since passed through it would widen the listener to `document`.
    const target = core.resolveListenerTarget(el, { listenOn: options.listenOn }, app);

    const handler = (e: Event) => {
      const { detail } = e as CustomEvent<SseMessageDetail>;
      if (detail.event === name) {
        action(e);
      }
    };

    target.addEventListener('rz:sse:message', handler);

    return () => target.removeEventListener('rz:sse:message', handler);
  },
};
