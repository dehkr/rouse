import { describe, expect, it, vi } from 'vite-plus/test';
import { sse as ssePlugin } from '../../../src/plugins/sse';
import { delay, HttpResponse, http, sse, worker } from '../helpers/network';
import { mount } from '../helpers/mount';
import type { HandlerCtx } from '../../../src/types';

/** Mounts with the sse plugin installed. */
const mountSse: typeof mount = (html, options) =>
  mount(html, { ...options, plugins: [ssePlugin] });

/** The part of MSW's stream client the tests use, open to any event name. */
interface Client {
  send(message: { event?: string; data: string }): void;
  close(): void;
}

/** Mocks a stream at `path` and resolves each connection's client as it opens. */
function stream(path: string) {
  const clients: Client[] = [];
  worker.use(
    sse(path, ({ client }) => {
      // MSW types `send` per declared event name; the tests send arbitrary names
      clients.push(client as unknown as Client);
    }),
  );
  return {
    clients,
    /** Resolves once the first connection has opened. */
    open: async () => {
      await expect.poll(() => clients.length).toBeGreaterThan(0);
      // Let EventSource fire `open` and Rouse subscribe its named events
      await delay(10);
      return clients[0]!;
    },
  };
}

describe('rz-sse', () => {
  it('places unnamed HTML messages where rz-place says', async () => {
    const s = stream('/api/events');
    const { $ } = await mountSse(
      `<div data-rz-sse="ready: /api/events" data-rz-place="innerHTML"></div>`,
    );
    (await s.open()).send({ data: '<b>one</b>' });
    await expect.poll(() => $('div').innerHTML).toBe('<b>one</b>');
  });

  it('leaves the host alone without rz-place', async () => {
    const s = stream('/api/events');
    const messages: unknown[] = [];
    const { $ } = await mountSse(`<div data-rz-sse="ready: /api/events">kept</div>`, {
      setup: (a) => a.on('rz:sse:message', (e) => messages.push(e.detail.data)),
    });
    (await s.open()).send({ data: '<b>one</b>' });
    // Messages route before the event fires
    await expect.poll(() => messages).toEqual(['<b>one</b>']);
    expect($('div').innerHTML).toBe('kept');
  });

  it('places a message when an ancestor stops rz:sse:message', async () => {
    const s = stream('/api/events');
    const { $ } = await mountSse(
      `<section><div data-rz-sse="ready: /api/events" data-rz-place="innerHTML"></div></section>`,
    );
    $('section').addEventListener('rz:sse:message', (e) => e.stopPropagation());
    (await s.open()).send({ data: '<b>one</b>' });
    await expect.poll(() => $('div').innerHTML).toBe('<b>one</b>');
  });

  it('deposits unnamed JSON messages into a store', async () => {
    const s = stream('/api/feed');
    const { $ } = await mountSse(`
      <script type="application/json" data-rz-store="feed"
        data-rz-sse="ready: /api/feed" data-rz-deposit="@feed">{ "n": 0, "title": "a" }</script>
      <b data-rz-text="@feed.n"></b>
    `);
    (await s.open()).send({ data: JSON.stringify({ n: 5 }) });
    await expect.poll(() => $('b').textContent).toBe('5');
  });

  it('delivers named events to sse-[name] on the stream or an ancestor, not beside it', async () => {
    const s = stream('/api/ticks');
    const ancestor = vi.fn();
    const beside = vi.fn();
    const besideRoot = vi.fn();
    await mountSse(
      `<div data-rz-scope="s">
        <article data-rz-on="sse-[tick]: ancestor">
          <section data-rz-sse="ready: /api/ticks"></section>
        </article>
        <b data-rz-on="sse-[tick]: beside"></b>
        <u data-rz-on="sse-[tick]|root: besideRoot"></u>
      </div>`,
      { scopes: { s: () => ({ ancestor, beside, besideRoot }) } },
    );
    (await s.open()).send({ event: 'tick', data: '1' });

    await expect.poll(() => ancestor.mock.calls.length).toBe(1);
    expect(besideRoot).toHaveBeenCalledOnce();
    expect(beside).not.toHaveBeenCalled();
  });

  it('ignores outside on sse-[name], listening on the element as without it', async () => {
    const s = stream('/api/ticks');
    const ancestor = vi.fn();
    const beside = vi.fn();
    await mountSse(
      `<div data-rz-scope="s">
        <article data-rz-on="sse-[tick]|outside: ancestor">
          <section data-rz-sse="ready: /api/ticks"></section>
        </article>
        <b data-rz-on="sse-[tick]|outside: beside"></b>
      </div>`,
      { scopes: { s: () => ({ ancestor, beside }) } },
    );
    (await s.open()).send({ event: 'tick', data: '1' });

    await expect.poll(() => ancestor.mock.calls.length).toBe(1);
    expect(beside).not.toHaveBeenCalled();
  });

  it('treats server messages named open and error as events, not connection state', async () => {
    const s = stream('/api/named');
    const named = vi.fn();
    const connection = vi.fn();
    const { $ } = await mountSse(
      `<div data-rz-scope="s" data-rz-on="sse-[open] sse-[error]: named">
        <section data-rz-sse="ready: /api/named" data-rz-place="innerHTML"></section>
      </div>`,
      {
        scopes: {
          s: () => ({
            named: ({ e }: HandlerCtx) => named((e as CustomEvent).detail.data),
          }),
        },
        setup: (a) => {
          a.on('rz:sse:open', () => connection('open'));
          // Canceling would close the stream if a message reached the error handler
          a.on('rz:sse:error', (e) => {
            connection('error');
            e.preventDefault();
          });
        },
      },
    );
    const client = await s.open();
    client.send({ event: 'open', data: 'a' });
    client.send({ event: 'error', data: 'b' });
    client.send({ data: '<b>still open</b>' });

    await expect.poll(() => $('section').innerHTML).toBe('<b>still open</b>');
    expect(named.mock.calls).toEqual([['a'], ['b']]);
    expect(connection.mock.calls).toEqual([['open']]);
  });

  it('closes the stream on an rz-close trigger', async () => {
    const s = stream('/api/job');
    const reasons: unknown[] = [];
    const { $ } = await mountSse(
      `<div data-rz-sse="ready: /api/job" data-rz-place="innerHTML" data-rz-close="sse-[done]"></div>`,
      { setup: (a) => a.on('rz:sse:close', (e) => reasons.push(e.detail.reason)) },
    );
    const client = await s.open();
    client.send({ event: 'done', data: '' });
    await expect.poll(() => reasons.length).toBe(1);

    // Closing cancels the mocked stream, and MSW logs a write that lands after the
    // cancel instead of dropping it. Whether this send lands after it is a race.
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    client.send({ data: '<b>late</b>' });
    errors.mockRestore();
    await delay(30);
    expect($('div').innerHTML).toBe('');
  });

  it('connects a new element afresh after the stream closes for good', async () => {
    const s = stream('/api/once');
    const reasons: unknown[] = [];
    const { $, root } = await mountSse(
      `<div class="a" data-rz-sse="ready: /api/once" data-rz-place="innerHTML"></div>`,
      {
        setup: (a) => {
          a.on('rz:sse:error', (e) => e.preventDefault());
          a.on('rz:sse:close', (e) => reasons.push(e.detail.reason));
        },
      },
    );
    (await s.open()).close();
    await expect.poll(() => reasons).toEqual(['canceled']);

    root.insertAdjacentHTML(
      'beforeend',
      `<div class="b" data-rz-sse="ready: /api/once" data-rz-place="innerHTML"></div>`,
    );
    await expect.poll(() => s.clients.length).toBe(2);
    await delay(10);
    s.clients[1]!.send({ data: 'again' });

    await expect.poll(() => $('.b').textContent).toBe('again');
    // The first element's stream ended; it doesn't silently join the new one
    expect($('.a').textContent).toBe('');
  });

  it("reopens on the element's next open trigger after the stream closes for good", async () => {
    const s = stream('/api/retry');
    const { $ } = await mountSse(
      `<button data-rz-sse="click: /api/retry" data-rz-place="innerHTML"></button>`,
      {
        setup: (a) => a.on('rz:sse:error', (e) => e.preventDefault()),
      },
    );
    $('button').click();
    (await s.open()).close();
    await delay(20);

    $('button').click();
    await expect.poll(() => s.clients.length).toBe(2);
    await delay(10);
    s.clients[1]!.send({ data: 'back' });
    await expect.poll(() => $('button').textContent).toBe('back');
  });

  it('shares one connection between elements on the same URL', async () => {
    const s = stream('/api/shared');
    const { root } = await mountSse(`
      <div class="a" data-rz-sse="ready: /api/shared" data-rz-place="innerHTML"></div>
      <div class="b" data-rz-sse="ready: /api/shared" data-rz-place="innerHTML"></div>
    `);
    (await s.open()).send({ data: 'hi' });
    await expect
      .poll(() => [...root.querySelectorAll('div')].map((d) => d.textContent))
      .toEqual(['hi', 'hi']);
    expect(s.clients).toHaveLength(1);
  });

  it('closes with reason teardown from app.root when the host leaves the DOM', async () => {
    const s = stream('/api/live');
    const closes: CustomEvent[] = [];
    const { $, root } = await mountSse(`<div data-rz-sse="ready: /api/live"></div>`, {
      setup: (a) => a.on('rz:sse:close', (e) => closes.push(e)),
    });
    const host = $('div');
    await s.open();
    host.remove();
    await expect.poll(() => closes.map((e) => e.detail.reason)).toEqual(['teardown']);
    expect(closes[0]!.target).toBe(root);
    expect(closes[0]!.detail.config.triggerEl).toBe(host);
  });

  it('closes when only its element is removed from an rz-render instance', async () => {
    const s = stream('/api/live');
    const reasons: string[] = [];
    const { $ } = await mountSse(
      `<template data-rz-render="@list.rows">
        <p><b data-rz-sse="ready: /api/live"></b></p>
      </template>`,
      {
        stores: { list: { rows: [1] } },
        setup: (a) => a.on('rz:sse:close', (e) => reasons.push(e.detail.reason)),
      },
    );
    await s.open();

    $('b').remove();

    await expect.poll(() => reasons).toEqual(['teardown']);
  });

  it('runs beside rz-fetch on one element, and closes when it is removed', async () => {
    const s = stream('/api/live');
    const fetched = vi.fn();
    worker.use(
      http.get('/api/item', () => {
        fetched();
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const reasons: string[] = [];
    const { $ } = await mountSse(
      `<b data-rz-fetch="ready: /api/item" data-rz-sse="ready: /api/live"></b>`,
      { setup: (a) => a.on('rz:sse:close', (e) => reasons.push(e.detail.reason)) },
    );
    await s.open();
    await expect.poll(() => fetched.mock.calls.length).toBe(1);

    $('b').remove();

    await expect.poll(() => reasons).toEqual(['teardown']);
  });

  it('opens a stream from app.sse and stops on close', async () => {
    const s = stream('/api/prog');
    const messages: unknown[] = [];
    const { app } = await mountSse('', {
      setup: (a) => a.on('rz:sse:message', (e) => messages.push(e.detail.data)),
    });
    const close = app.sse('/api/prog');
    const client = await s.open();
    client.send({ data: JSON.stringify({ a: 1 }) });
    await expect.poll(() => messages).toEqual([{ a: 1 }]);

    close();
    client.send({ data: 'after' });
    await delay(30);
    expect(messages).toHaveLength(1);
  });
});

describe('without the sse plugin', () => {
  const HINT = 'needs the sse plugin. Install it with rouse({ plugins: [sse] }).';

  it('warns for rz-sse and opens no stream', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    // An unmocked request under /api/ fails the test, so this also proves no connection
    const { $ } = await mount(`<div data-rz-sse="ready: /api/none"></div>`);

    expect(warn).toHaveBeenCalledOnce();
    expect(warn).toHaveBeenCalledWith(`[Rouse] rz-sse: ${HINT}`, $('div'));
  });

  it('warns for an sse trigger in markup and from app.on', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { app, $ } = await mount(`<a data-rz-fetch="sse-[ping]: /api/none"></a>`);

    expect(warn).toHaveBeenCalledWith(`[Rouse] The 'sse' trigger ${HINT}`, $('a'));

    app.on({ sse: 'ping' }, () => {});
    expect(warn).toHaveBeenCalledTimes(2);
  });

  it('throws an install hint from app.sse()', async () => {
    const { app } = await mount('');

    expect(() => app.sse('/api/none')).toThrow(`[Rouse] app.sse() ${HINT}`);
  });

  it('streams only in the app that installed it', async () => {
    const s = stream('/api/shared');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const markup = `<div data-rz-sse="ready: /api/shared" data-rz-place="innerHTML"></div>`;
    const withPlugin = await mountSse(markup);
    const without = await mount(markup);

    (await s.open()).send({ data: '<b>hi</b>' });

    await expect.poll(() => withPlugin.$('div').innerHTML).toBe('<b>hi</b>');
    expect(without.$('div').innerHTML).toBe('');
    expect(warn).toHaveBeenCalledOnce();
  });
});
