import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { delay, HttpResponse, http, worker } from '../helpers/network';
import { mount } from '../helpers/mount';

const html = (body: string, headers: Record<string, string> = {}) =>
  new HttpResponse(body, { headers: { 'Content-Type': 'text/html', ...headers } });

describe('response headers', () => {
  it('dispatches a Rouse-Trigger event from the trigger after success', async () => {
    worker.use(
      http.post('/api/save', () => html('', { 'Rouse-Trigger': 'entry-added' })),
    );
    const order: string[] = [];
    const refresh = vi.fn(() => order.push('entry-added'));
    const { $ } = await mount(
      `<div data-rz-scope="s" data-rz-on="entry-added: refresh">
        <button data-rz-fetch="click: POST /api/save" data-rz-place="null">Save</button>
      </div>`,
      {
        scopes: { s: () => ({ refresh }) },
        setup: (a) => a.on('rz:fetch:success', () => order.push('success')),
      },
    );
    $('button').click();
    await expect.poll(() => refresh.mock.calls.length).toBe(1);
    expect(order).toEqual(['success', 'entry-added']);
  });

  it('routes an error body into a store with Rouse-Deposit', async () => {
    worker.use(
      http.post('/api/signup', () =>
        HttpResponse.json(
          { email: 'Enter a valid email address.' },
          { status: 422, headers: { 'Rouse-Deposit': '@errors' } },
        ),
      ),
    );
    const { $ } = await mount(`
      <script type="application/json" data-rz-store="errors">{}</script>
      <form action="/api/signup" method="post" data-rz-fetch="submit">
        <input name="email" data-rz-class="invalid: @errors.email">
        <p data-rz-text="@errors.email"></p>
        <button>Sign up</button>
      </form>
    `);
    $('button').click();
    await expect.poll(() => $('p').textContent).toBe('Enter a valid email address.');
    expect($('input').classList.contains('invalid')).toBe(true);
  });

  it('removes the trigger on an empty 204 with Rouse-Place: delete', async () => {
    worker.use(
      http.delete(
        '/api/item/1',
        () =>
          new HttpResponse(null, { status: 204, headers: { 'Rouse-Place': 'delete' } }),
      ),
    );
    const { root, $ } = await mount(
      `<ul><li data-rz-fetch="click: DELETE /api/item/1">one</li><li>two</li></ul>`,
    );
    $('li').click();
    await expect.poll(() => root.querySelectorAll('li').length).toBe(1);
    expect($('li').textContent).toBe('two');
  });

  describe('URL headers', () => {
    const start = location.href;
    afterEach(() => history.replaceState(history.state, '', start));

    it('replaces the URL with Rouse-Replace-Url', async () => {
      worker.use(
        http.get('/api/tab', () => html('tab', { 'Rouse-Replace-Url': '?tab=2' })),
      );
      const { $ } = await mount(`<button data-rz-fetch="click: /api/tab">Go</button>`);
      const length = history.length;
      $('button').click();
      await expect.poll(() => new URL(location.href).searchParams.get('tab')).toBe('2');
      expect(history.length).toBe(length);
    });

    it('ignores a cross-origin Rouse-Replace-Url', async () => {
      worker.use(
        http.get('/api/tab', () =>
          html('tab', { 'Rouse-Replace-Url': 'https://example.com/x' }),
        ),
      );
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const { $ } = await mount(`<button data-rz-fetch="click: /api/tab">Go</button>`);
      $('button').click();
      await expect.poll(() => $('button').textContent).toBe('tab');
      expect(location.href).toBe(start);
      warn.mockRestore();
    });
  });
});

describe('response header origin', () => {
  it('ignores Rouse-* headers from a cross-origin response', async () => {
    worker.use(
      http.get('https://other.test/api', () =>
        html('<b>third party</b>', {
          'Rouse-Place': '#target',
          'Rouse-Trigger': 'entry-added',
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Expose-Headers': 'Rouse-Place, Rouse-Trigger',
        }),
      ),
    );
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const triggered = vi.fn();
    const { app, $ } = await mount(`<div id="target">kept</div>`, {
      setup: (a) => a.on('entry-added', triggered),
    });
    await app.fetch('https://other.test/api');
    expect($('#target').textContent).toBe('kept');
    expect(triggered).not.toHaveBeenCalled();
    expect(warn.mock.calls.some(([msg]) => String(msg).includes('cross-origin'))).toBe(
      true,
    );
  });

  it("refuses a Rouse-Redirect that isn't an http(s) URL", async () => {
    worker.use(
      http.get(
        '/api/r',
        () =>
          new HttpResponse(null, {
            status: 204,
            headers: { 'Rouse-Redirect': 'javascript:void(window.__rzRedirectProbe=1)' },
          }),
      ),
    );
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { app } = await mount('');
    await app.fetch('/api/r');
    await delay(50);
    expect((window as any).__rzRedirectProbe).toBeUndefined();
    expect(warn.mock.calls.some(([msg]) => String(msg).includes('Rouse-Redirect'))).toBe(
      true,
    );
  });
});

describe('placement events', () => {
  it('places a response when an ancestor stops rz:fetch:success', async () => {
    worker.use(http.get('/api/x', () => html('<b>new</b>')));
    const { $ } = await mount(
      `<section><button data-rz-fetch="click: /api/x" data-rz-place="#out">Go</button></section>
       <div id="out"></div>`,
    );
    $('section').addEventListener('rz:fetch:success', (e) => e.stopPropagation());
    $('button').click();
    await expect.poll(() => $('#out').innerHTML).toBe('<b>new</b>');
  });

  it('cancels a placement from rz:dom:place:before', async () => {
    worker.use(http.get('/api/x', () => html('<b>new</b>')));
    const placed = vi.fn();
    const { $ } = await mount(`<button data-rz-fetch="click: /api/x">old</button>`, {
      setup: (a) => {
        a.on('rz:dom:place:before', (e) => e.preventDefault());
        a.on('rz:dom:place', placed);
      },
    });
    const success = new Promise((resolve) =>
      $('button').addEventListener('rz:fetch:end', resolve, { once: true }),
    );
    $('button').click();
    await success;
    expect($('button').textContent).toBe('old');
    expect(placed).not.toHaveBeenCalled();
  });

  it('places a rewritten payload', async () => {
    worker.use(http.get('/api/x', () => html('<b>new</b>')));
    const { $ } = await mount(`<button data-rz-fetch="click: /api/x">old</button>`, {
      setup: (a) =>
        a.on('rz:dom:place:before', (e) => {
          e.detail.payload = '<i>rewritten</i>';
        }),
    });
    $('button').click();
    await expect.poll(() => $('button').innerHTML).toBe('<i>rewritten</i>');
  });

  it('binds directives inside placed HTML', async () => {
    worker.use(
      http.get('/api/frag', () => html('<span data-rz-text="@user.name"></span>')),
    );
    const { app, $ } = await mount(
      `<button data-rz-fetch="click: /api/frag" data-rz-place="#out">Go</button><div id="out"></div>`,
      { stores: { user: { name: 'Ada' } } },
    );
    $('button').click();
    await expect.poll(() => $('#out span').textContent).toBe('Ada');
    app.stores.get('user')!.name = 'Grace';
    expect($('#out span').textContent).toBe('Grace');
  });
});

describe('body download', () => {
  // Headers arrive at once; the body finishes 200ms later
  const slowJson = () => {
    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      async start(controller) {
        controller.enqueue(encoder.encode('{"a":'));
        await delay(200);
        controller.enqueue(encoder.encode('1}'));
        controller.close();
      },
    });
    return new HttpResponse(stream, { headers: { 'Content-Type': 'application/json' } });
  };

  it('reports a request replaced during the download as CANCELED', async () => {
    worker.use(http.get('/api/slow', slowJson));
    const { app } = await mount('');
    const first = app.fetch('/api/slow', { abortKey: 'k' });
    await delay(50);
    const second = app.fetch('/api/slow', { abortKey: 'k' });
    expect((await first).error?.code).toBe('CANCELED');
    expect((await second).data).toEqual({ a: 1 });
  });

  it('reports a timeout during the download as TIMEOUT', async () => {
    worker.use(http.get('/api/slow', slowJson));
    const { app } = await mount('');
    const { error } = await app.fetch('/api/slow', { timeout: 50 });
    expect(error?.code).toBe('TIMEOUT');
  });

  it('reports a signal abort during the download as CANCELED', async () => {
    worker.use(http.get('/api/slow', slowJson));
    const { app } = await mount('');
    const controller = new AbortController();
    const pending = app.fetch('/api/slow', { signal: controller.signal });
    await delay(50);
    controller.abort();
    expect((await pending).error?.code).toBe('CANCELED');
  });

  it('reports a body that fails mid-download as NETWORK_ERROR', async () => {
    worker.use(
      http.get('/api/broken', () => {
        const stream = new ReadableStream({
          start(controller) {
            controller.enqueue(new TextEncoder().encode('{"a":'));
            controller.error(new Error('connection reset'));
          },
        });
        return new HttpResponse(stream, {
          headers: { 'Content-Type': 'application/json' },
        });
      }),
    );
    const { app } = await mount('');
    const { error } = await app.fetch('/api/broken');
    expect(error?.code).toBe('NETWORK_ERROR');
  });
});
