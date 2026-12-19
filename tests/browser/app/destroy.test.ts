import { describe, expect, it, vi } from 'vite-plus/test';
import { sync } from '../../../src/plugins/sync';
import { delay, HttpResponse, http, worker } from '../helpers/network';
import { mount } from '../helpers/mount';

/**
 * Serves every method on `path` after `ms`, long enough for `destroy()` to run first.
 * `received` resolves once the request reaches the server.
 */
function serveSlowly(path: string, ms = 300) {
  const received = Promise.withResolvers<void>();
  worker.use(
    http.all(path, async () => {
      received.resolve();
      await delay(ms);
      return HttpResponse.json({ count: 1 });
    }),
  );
  return received.promise;
}

/** Records the request-axis outcome (`abort`, `error`, `success`) of `family` on `root`. */
function outcomes(root: Element, family: string) {
  const heard: string[] = [];
  for (const phase of ['abort', 'error', 'success']) {
    root.addEventListener(`rz:${family}:${phase}`, () => heard.push(phase));
  }
  return heard;
}

describe('destroy() and in-flight requests', () => {
  it('cancels an app.fetch GET', async () => {
    const received = serveSlowly('/api/slow');
    const { app } = await mount('');
    const pending = app.fetch('/api/slow');

    await received;
    app.destroy();
    const { error } = await pending;
    expect(error?.code).toBe('CANCELED');
  });

  it('cancels an app.fetch POST', async () => {
    const received = serveSlowly('/api/slow');
    const { app } = await mount('');
    const pending = app.fetch('/api/slow', { method: 'POST', body: { a: 1 } });

    await received;
    app.destroy();
    const { error } = await pending;
    expect(error?.code).toBe('CANCELED');
  });

  it('cancels an rz-fetch GET', async () => {
    const received = serveSlowly('/api/slow');
    const { app, $, root } = await mount(
      `<button data-rz-fetch="click: /api/slow" data-rz-place="null">Go</button>`,
    );
    const heard = outcomes(root, 'fetch');
    $('button').click();

    await received;
    app.destroy();
    await expect.poll(() => heard, { timeout: 1000 }).toEqual(['abort']);
  });

  it('cancels an rz-fetch POST', async () => {
    const received = serveSlowly('/api/slow');
    const { app, $, root } = await mount(
      `<button data-rz-fetch="click: POST /api/slow" data-rz-place="null">Go</button>`,
    );
    const heard = outcomes(root, 'fetch');
    $('button').click();

    await received;
    app.destroy();
    await expect.poll(() => heard, { timeout: 1000 }).toEqual(['abort']);
  });

  it('cancels a store pull', async () => {
    const received = serveSlowly('/api/counter');
    const { app, root } = await mount('', {
      plugins: [sync],
      setup: (a) => a.store('counter', { count: 0 }, { url: '/api/counter' }),
    });
    const heard = outcomes(root, 'pull');
    const pending = app.stores.pull('counter');

    await received;
    app.destroy();
    await pending;
    expect(heard).toEqual(['abort']);
  });

  it('cancels a store push', async () => {
    const received = serveSlowly('/api/counter');
    const { app, root } = await mount('', {
      plugins: [sync],
      setup: (a) => a.store('counter', { count: 0 }, { url: '/api/counter' }),
    });
    const heard = outcomes(root, 'push');
    app.stores.get('counter')!.count = 1;
    const pending = app.stores.push('counter');

    await received;
    app.destroy();
    await pending;
    expect(heard).toEqual(['abort']);
  });
});

describe('destroy() and closed listeners', () => {
  it('leaves nothing attached to the app signal for an app.on closed early', async () => {
    const { app } = await mount('');
    const target = new EventTarget();
    const removed = vi.spyOn(target, 'removeEventListener');

    const close = app.on(target, 'ping', () => {});
    close();
    expect(removed).toHaveBeenCalledTimes(1);

    app.destroy();
    expect(removed).toHaveBeenCalledTimes(1);
  });

  it('removes an app.on listener on destroy()', async () => {
    const { app } = await mount('');
    const target = new EventTarget();
    const heard = vi.fn();

    app.on(target, 'ping', heard);
    app.destroy();
    target.dispatchEvent(new Event('ping'));
    expect(heard).not.toHaveBeenCalled();
  });
});
