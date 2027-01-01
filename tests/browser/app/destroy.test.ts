import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import type { RouseConfig } from '../../../src/app';
import { rouse } from '../../../src/index';
import { sse as ssePlugin } from '../../../src/plugins/sse';
import { sync } from '../../../src/plugins/sync';
import { delay, HttpResponse, http, sse, worker } from '../helpers/network';
import { mount } from '../helpers/mount';

const roots: HTMLElement[] = [];

afterEach(() => {
  roots.splice(0).forEach((root) => root.remove());
  vi.restoreAllMocks();
});

/** Creates an app on a fresh root without starting it. */
function create(html = '', config: Omit<RouseConfig, 'root'> = {}) {
  const root = document.createElement('div');
  root.innerHTML = html;
  document.body.append(root);
  roots.push(root);
  return { app: rouse({ ...config, root }), root };
}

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
      `<button data-rz-fetch="click: /api/slow">Go</button>`,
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
      `<button data-rz-fetch="click: POST /api/slow">Go</button>`,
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

describe('destroy() before start()', () => {
  it('releases the root for another app', () => {
    const { app, root } = create();

    app.destroy();
    const next = rouse({ root });

    expect(next.root).toBe(root);
    next.destroy();
  });

  it('removes app.on listeners without firing rz:app:destroy', () => {
    const { app, root } = create();
    const click = vi.fn();
    const destroyed = vi.fn();
    app.on('click', click);
    root.addEventListener('rz:app:destroy', destroyed);

    app.destroy();
    root.click();

    expect(click).not.toHaveBeenCalled();
    expect(destroyed).not.toHaveBeenCalled();
  });

  it('cancels an app.fetch in flight', async () => {
    const received = serveSlowly('/api/slow');
    const { app } = create();
    const pending = app.fetch('/api/slow');

    await received;
    app.destroy();
    const { error } = await pending;

    expect(error?.code).toBe('CANCELED');
  });

  it('closes an app.sse stream', () => {
    worker.use(sse('/api/events', () => {}));
    const { app, root } = create('', { plugins: [ssePlugin] });
    const reasons: string[] = [];
    root.addEventListener('rz:sse:close', (e) =>
      reasons.push((e as CustomEvent).detail.reason),
    );
    app.sse('/api/events');

    app.destroy();

    expect(reasons).toEqual(['teardown']);
  });

  it('leaves start() doing nothing', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { app, root } = create();
    const started = vi.fn();
    root.addEventListener('rz:app:start', started);

    app.destroy();
    app.start();

    expect(started).not.toHaveBeenCalled();
  });
});

describe('destroy() during start()', () => {
  const BUTTON = '<button data-rz-on="click: @label.hit"></button>';

  it('from an rz:app:start listener stops the scan and leaves the root unobserved', () => {
    const { app, root } = create(BUTTON);
    const hit = vi.fn();
    app.store('label', { hit });
    app.on('rz:app:start', () => app.destroy());
    const observe = vi.spyOn(MutationObserver.prototype, 'observe');

    app.start();
    root.querySelector('button')!.click();

    expect(hit).not.toHaveBeenCalled();
    expect(observe).not.toHaveBeenCalledWith(root, expect.anything());
  });

  it('from a scope setup stops the scan before later scopes and requests', () => {
    const { app, root } = create(
      `<p data-rz-scope="ender"></p>
       <p data-rz-scope="later"></p>
       <button data-rz-fetch="click: /api/after"></button>`,
    );
    const later = vi.fn(() => ({}));
    const requested = vi.fn();
    app.scope('ender', () => {
      app.destroy();
      return {};
    });
    app.scope('later', later);
    root.addEventListener('rz:fetch:config', requested);

    app.start();
    root.querySelector('button')!.click();

    expect(later).not.toHaveBeenCalled();
    expect(requested).not.toHaveBeenCalled();
  });

  it("from another app's disconnect() stops the scan", async () => {
    const { app, root } = create(BUTTON);
    const hit = vi.fn();
    app.store('label', { hit });
    const disconnect = vi.fn(() => app.destroy());
    const { $ } = await mount('<p data-rz-scope="other"></p>', {
      scopes: { other: () => ({ disconnect }) },
    });

    // Queued until `start()` flushes it
    $('p').remove();
    app.start();
    root.querySelector('button')!.click();

    expect(disconnect).toHaveBeenCalledOnce();
    expect(hit).not.toHaveBeenCalled();
  });
});
