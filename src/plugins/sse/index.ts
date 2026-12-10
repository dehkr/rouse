import type { RousePlugin, RouseSse } from 'rousejs';
import { setCore } from '../core';
import { openBoundStream } from './engine';
import { rzSse } from './rz-sse';
import { sseSource } from './trigger';

declare module 'rousejs' {
  interface RouseApp {
    /**
     * Opens a server-sent events stream, or joins one already open at the same URL.
     *
     * Without `triggerEl`, messages aren't placed or deposited, so listen for
     * `rz:sse:message`. Pass `signal: term` inside a scope to end the subscription with it.
     * Requires the `sse` plugin.
     *
     * @returns A function that ends this subscription.
     *
     * @example
     * const close = app.sse('/api/feed', { signal: term });
     */
    sse: RouseSse;
  }
}

/**
 * Opens server-sent event streams: `rz-sse`, `rz-close`, the `sse-[name]` trigger,
 * and `app.sse()`. Install with `rouse({ plugins: [sse] })`.
 */
export const sse: RousePlugin = {
  name: 'sse',
  version: __VERSION__,
  install({ app, core }) {
    setCore(core);

    app._addStandaloneDirective(rzSse);
    app._triggerSources.set('sse', sseSource);

    // Released when the app-lifetime signal or the caller's signal aborts
    app.sse = (resource, options = {}) =>
      openBoundStream(app, resource, options, app._bindSignal(options.signal));
  },
};
