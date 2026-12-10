/*
 * Rouse's own events go through `dispatchFrom`, never the public `dispatch`, so `app.on`
 * always hears them. An event fires from the element it describes, or from the app root
 * once that element has left the root. Without the fallback, these events would bubble
 * through a detached subtree, or through another app's root if the element moved there:
 * - teardown events, since `MutationObserver` reports a removal only after it happens
 * - late events of a request whose trigger was removed
 *
 * The fallback is resolved at dispatch time. Each event's `detail` must name its
 * element, since `e.target` may be the root.
 */

import type { LifecycleEventMap } from '../types';

/** Dispatches a bubbling custom event from `el`. `options` overrides the defaults. */
export function dispatch<N extends string>(
  el: EventTarget,
  name: N,
  detail?: N extends keyof LifecycleEventMap ? LifecycleEventMap[N] : any,
  options?: CustomEventInit,
): CustomEvent<N extends keyof LifecycleEventMap ? LifecycleEventMap[N] : any>;

export function dispatch(
  el: EventTarget,
  name: string,
  detail: any = {},
  options: CustomEventInit = {},
): CustomEvent {
  const event = new CustomEvent(name, {
    bubbles: true,
    cancelable: false,
    ...options,
    detail,
  });
  el.dispatchEvent(event);

  return event;
}

/** Dispatches from `el`, or from `root` once `el` has left `root`. */
export function dispatchFrom<N extends string>(
  el: Element,
  root: Element,
  name: N,
  detail?: N extends keyof LifecycleEventMap ? LifecycleEventMap[N] : any,
  options?: CustomEventInit,
): CustomEvent<N extends keyof LifecycleEventMap ? LifecycleEventMap[N] : any> {
  return dispatch(root.contains(el) ? el : root, name, detail, options);
}
