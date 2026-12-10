import type { RousePlugin, RouseSse } from 'rousejs';
import { setCore } from '../core';
import { openBoundStream } from './engine';
import { rzSse } from './rz-sse';
import { sseSource } from './trigger';

declare module 'rousejs' {
  interface RouseApp {
    /**
     * Subscribes to a server-sent events stream, sharing the connection with any other
     * subscriber to the same URL. The returned function, `options.signal`, and
     * `app.destroy()` each end this subscription, and the connection closes once nothing
     * uses it. Inside a scope, pass `signal: term` to end it with the scope. Requires the
     * `sse` plugin.
     *
     * @example
     * const close = app.sse('/api/feed');
     * app.on('rz:sse:message', (e) => {
     *   const { event, data } = e.detail;
     *   if (event === 'message' && typeof data === 'string') {
     *     app.place(feedEl, data, { position: 'beforeend' });
     *   }
     * });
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
