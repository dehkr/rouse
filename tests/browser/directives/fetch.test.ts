import { describe, expect, it, vi } from 'vite-plus/test';
import type { LifecycleEventMap } from '../../../src/types';
import { delay, HttpResponse, http, worker } from '../helpers/network';
import { mount, nextFrame } from '../helpers/mount';
import { sync } from '../../../src/plugins/sync';

const html = (body: string, headers: Record<string, string> = {}) =>
  new HttpResponse(body, { headers: { 'Content-Type': 'text/html', ...headers } });

describe('rz-fetch', () => {
  it('leaves the trigger alone without rz-place', async () => {
    worker.use(http.get('/api/greeting', () => html('<b>hi</b>')));
    const placed = vi.fn();
    const succeeded = vi.fn();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { $ } = await mount(
      `<button data-rz-fetch="click: /api/greeting">Load</button>`,
      {
        setup: (a) => {
          a.on('rz:dom:place:before', placed);
          a.on('rz:fetch:success', (e) => succeeded(e.detail.data));
        },
      },
    );
    const ended = new Promise((resolve) =>
      $('button').addEventListener('rz:fetch:end', resolve, { once: true }),
    );
    $('button').click();
    await ended;
    expect($('button').innerHTML).toBe('Load');
    expect(succeeded).toHaveBeenCalledExactlyOnceWith('<b>hi</b>');
    expect(placed).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('places into the trigger with a position alone', async () => {
    worker.use(http.get('/api/greeting', () => html('<b>hi</b>')));
    const { $ } = await mount(
      `<button data-rz-fetch="click: /api/greeting" data-rz-place="innerHTML">Load</button>`,
    );
    $('button').click();
    await expect.poll(() => $('button').innerHTML).toBe('<b>hi</b>');
  });

  it.each([
    ['an empty value', '', 'empty'],
    ['a blank value', ' ', 'empty'],
    ['a position with no selector after its colon', 'beforeend:', 'trailing colon'],
  ])('places nothing for %s, with a warning', async (_, value, message) => {
    worker.use(http.get('/api/greeting', () => html('<b>hi</b>')));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { $ } = await mount(
      `<button data-rz-fetch="click: /api/greeting" data-rz-place="${value}">Load</button>`,
    );
    const ended = new Promise((resolve) =>
      $('button').addEventListener('rz:fetch:end', resolve, { once: true }),
    );
    $('button').click();
    await ended;
    expect($('button').innerHTML).toBe('Load');
    expect(warn).toHaveBeenCalledOnce();
    expect(String(warn.mock.calls[0]![0])).toContain(message);
    warn.mockRestore();
  });

  it('places into the rz-place target at the given position', async () => {
    worker.use(http.post('/api/log', () => html('<li>entry</li>')));
    const { $ } = await mount(`
      <button data-rz-fetch="click: POST /api/log" data-rz-place="beforeend: #log">Add</button>
      <ul id="log"><li>first</li></ul>
    `);
    $('button').click();
    await expect.poll(() => $('#log').children.length).toBe(2);
    expect($('#log').lastElementChild?.textContent).toBe('entry');
  });

  it('matches rz-place positions case-insensitively', async () => {
    worker.use(http.post('/api/log', () => html('<li>entry</li>')));
    const { $ } = await mount(`
      <button data-rz-fetch="click: POST /api/log" data-rz-place="afterBegin: #log">Add</button>
      <ul id="log"><li>first</li></ul>
    `);
    $('button').click();
    await expect.poll(() => $('#log').children.length).toBe(2);
    expect($('#log').firstElementChild?.textContent).toBe('entry');
  });

  it('skips a placement with an unknown position and runs the others', async () => {
    worker.use(http.post('/api/log', () => html('<li>entry</li>')));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { $ } = await mount(`
      <button data-rz-fetch="click: POST /api/log"
        data-rz-place="afterbgin: #log, beforeend: #other">Add</button>
      <ul id="log"><li>first</li></ul>
      <ul id="other"></ul>
    `);
    $('button').click();
    await expect.poll(() => $('#other').children.length).toBe(1);
    expect($('#log').innerHTML).toBe('<li>first</li>');
    expect(
      warn.mock.calls.some(([msg]) =>
        String(msg).includes("invalid value 'afterbgin: #log'"),
      ),
    ).toBe(true);
  });

  it.each([
    ['a selector alone', '#other', "invalid value '#other'"],
    ['a store', '@cart', "invalid value '@cart'"],
    ['an empty selector', "innerHTML: ''", 'no targets found'],
  ])('places nothing for %s, with a warning', async (_, value, message) => {
    worker.use(http.get('/api/x', () => html('new')));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { $ } = await mount(`
      <button data-rz-fetch="click: /api/x" data-rz-place="${value}">Go</button>
      <div id="other">kept</div>
    `);
    const ended = new Promise((resolve) =>
      $('button').addEventListener('rz:fetch:end', resolve, { once: true }),
    );
    $('button').click();
    await ended;
    expect($('button').innerHTML).toBe('Go');
    expect($('#other').innerHTML).toBe('kept');
    expect(warn).toHaveBeenCalledOnce();
    expect(String(warn.mock.calls[0]![0])).toContain(message);
    warn.mockRestore();
  });

  it.each([
    ['beforeend: #log, #status', 'log new', 'status', 'Go', 1],
    ["beforeend: '#log, #status'", 'log new', 'status new', 'Go', 0],
    ['beforeend: #log, innerHTML', 'log new', 'status', ' new', 0],
  ])('resolves the placements in "%s"', async (value, log, status, button, warnings) => {
    worker.use(http.get('/api/x', () => html(' new')));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { $ } = await mount(`
      <button data-rz-fetch="click: /api/x" data-rz-place="${value}">Go</button>
      <p id="log">log</p><p id="status">status</p>
    `);
    const ended = new Promise((resolve) =>
      $('button').addEventListener('rz:fetch:end', resolve, { once: true }),
    );
    $('button').click();
    await ended;
    expect($('#log').innerHTML).toBe(log);
    expect($('#status').innerHTML).toBe(status);
    expect($('button').innerHTML).toBe(button);
    expect(warn).toHaveBeenCalledTimes(warnings);
    warn.mockRestore();
  });

  it('ignores a selector alone in Rouse-Place, with a warning', async () => {
    worker.use(http.get('/api/x', () => html('new', { 'Rouse-Place': '#other' })));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { app, $ } = await mount(`<div id="other">kept</div>`);
    await app.fetch('/api/x');
    expect($('#other').innerHTML).toBe('kept');
    expect(warn).toHaveBeenCalledOnce();
    expect(String(warn.mock.calls[0]![0])).toContain(
      "Rouse-Place: invalid value '#other'",
    );
    warn.mockRestore();
  });

  it('lets a Rouse-Place response header override rz-place', async () => {
    worker.use(
      http.get('/api/x', () =>
        html('<i>from header</i>', { 'Rouse-Place': 'innerHTML: #other' }),
      ),
    );
    const { $ } = await mount(`
      <button data-rz-fetch="click: /api/x" data-rz-place="innerHTML: #target">Go</button>
      <div id="target"></div><div id="other"></div>
    `);
    $('button').click();
    await expect.poll(() => $('#other').innerHTML).toBe('<i>from header</i>');
    expect($('#target').innerHTML).toBe('');
  });

  it('places where Rouse-Place says without rz-place', async () => {
    worker.use(
      http.get('/api/x', () =>
        html('<i>from header</i>', { 'Rouse-Place': 'innerHTML: #other' }),
      ),
    );
    const { $ } = await mount(`
      <button data-rz-fetch="click: /api/x">Go</button>
      <div id="other"></div>
    `);
    $('button').click();
    await expect.poll(() => $('#other').innerHTML).toBe('<i>from header</i>');
    expect($('button').innerHTML).toBe('Go');
  });

  it("ignores the app root's rz-place for app.fetch without a triggerEl", async () => {
    worker.use(http.get('/api/x', () => html('<b>new</b>')));
    const { app, $ } = await mount(`<p>kept</p>`, {
      setup: (a) => a.root.setAttribute('data-rz-place', 'innerHTML'),
    });
    const { data } = await app.fetch('/api/x');
    expect(data).toBe('<b>new</b>');
    expect($('p').textContent).toBe('kept');
  });

  it('merges a JSON response into the rz-deposit store', async () => {
    worker.use(http.get('/api/user', () => HttpResponse.json({ name: 'Grace' })));
    const { app, $ } = await mount(
      `<button data-rz-fetch="click: /api/user" data-rz-deposit="@user">Load</button>`,
      { stores: { user: { name: 'Ada', role: 'admin' } } },
    );
    $('button').click();
    await expect.poll(() => app.stores.get('user')?.name).toBe('Grace');
    expect(app.stores.get('user')?.role).toBe('admin');
  });

  it('places nothing for a JSON string response', async () => {
    worker.use(http.post('/api/like', () => HttpResponse.json('ok')));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { $ } = await mount(
      `<button data-rz-fetch="click: POST /api/like" data-rz-place="innerHTML">Like</button>`,
    );
    const ended = new Promise((resolve) =>
      $('button').addEventListener('rz:fetch:end', resolve, { once: true }),
    );
    $('button').click();
    await ended;
    expect($('button').textContent).toBe('Like');
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('ignores a JSON string response with no destination, without a warning', async () => {
    worker.use(http.post('/api/like', () => HttpResponse.json('ok')));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { $ } = await mount(
      `<button data-rz-fetch="click: POST /api/like">Like</button>`,
    );
    const ended = new Promise((resolve) =>
      $('button').addEventListener('rz:fetch:end', resolve, { once: true }),
    );
    $('button').click();
    await ended;
    expect($('button').textContent).toBe('Like');
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('returns a JSON scalar to app.fetch without a trigger, without a warning', async () => {
    worker.use(http.get('/api/count', () => HttpResponse.json(3)));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { app } = await mount(`<div></div>`);
    const { data } = await app.fetch('/api/count');
    expect(data).toBe(3);
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('sends the Rouse-Request header and a field’s own name and value', async () => {
    let request: Request | undefined;
    worker.use(
      http.get('/api/search', ({ request: r }) => {
        request = r;
        return html('');
      }),
    );
    const { $ } = await mount(
      `<input name="q" value="rouse" data-rz-fetch="change: /api/search">`,
    );
    $('input').dispatchEvent(new Event('change', { bubbles: true }));
    await expect.poll(() => request).toBeDefined();
    expect(request!.headers.get('Rouse-Request')).toBe('true');
    expect(new URL(request!.url).searchParams.get('q')).toBe('rouse');
  });

  it('fires request events in order: config, start, success, end', async () => {
    worker.use(http.get('/api/ok', () => html('ok')));
    const events: string[] = [];
    const { app, $ } = await mount(`<button data-rz-fetch="click: /api/ok">Go</button>`, {
      setup: (a) => {
        for (const phase of ['config', 'start', 'success', 'error', 'abort', 'end']) {
          a.on(`rz:fetch:${phase}`, () => events.push(phase));
        }
      },
    });
    $('button').click();
    await expect.poll(() => events.at(-1)).toBe('end');
    expect(events).toEqual(['config', 'start', 'success', 'end']);
    expect(app.root.contains($('button'))).toBe(true);
  });

  it('sends nothing when a rz:fetch:config listener cancels', async () => {
    let served = 0;
    worker.use(
      http.get('/api/ok', () => {
        served++;
        return html('ok');
      }),
    );
    const events: string[] = [];
    const { app, $ } = await mount(`<button>Go</button>`, {
      setup: (a) => {
        for (const phase of ['config', 'start', 'success', 'error', 'abort', 'end']) {
          a.on(`rz:fetch:${phase}`, () => events.push(phase));
        }
        a.on('rz:fetch:config', (e) => e.preventDefault());
      },
    });
    const button = $('button');
    const classChanges = new MutationObserver(() => {});
    classChanges.observe(button, { attributeFilter: ['class'] });

    const { error } = await app.fetch('/api/ok', { triggerEl: button });

    expect(error?.code).toBe('CANCELED');
    expect(events).toEqual(['config']);
    expect(classChanges.takeRecords()).toHaveLength(0);
    expect(served).toBe(0);
  });

  it('types the config as read-only on the events after :config', () => {
    // Never called: `pnpm run types` fails if either edit compiles
    const edit = (detail: LifecycleEventMap['rz:fetch:start' | 'rz:push:end']) => {
      // @ts-expect-error -- change a request in `:config` or a request interceptor
      detail.config.headers.Authorization = 'Bearer x';
      // @ts-expect-error -- change a request in `:config` or a request interceptor
      detail.config.url = '/elsewhere';
    };
    expect(edit).toBeTypeOf('function');
  });

  it('reports an error status through rz:fetch:error and leaves the DOM alone', async () => {
    worker.use(http.get('/api/fail', () => new HttpResponse('nope', { status: 500 })));
    const onError = vi.fn();
    const { $ } = await mount(
      `<button data-rz-fetch="click: /api/fail" data-rz-place="innerHTML">Original</button>`,
      {
        setup: (a) => a.on('rz:fetch:error', (e) => onError(e.detail.error?.code)),
      },
    );
    $('button').click();
    await expect.poll(() => onError.mock.calls.length).toBe(1);
    expect(onError).toHaveBeenCalledWith(500);
    expect($('button').textContent).toBe('Original');
  });

  it('keeps abort keys separate per app', async () => {
    worker.use(
      http.get('/api/read', async () => {
        await delay(50);
        return HttpResponse.json({ ok: true });
      }),
      http.post('/api/write', async () => {
        await delay(50);
        return HttpResponse.json({ ok: true });
      }),
    );
    const { app: first } = await mount('');
    const { app: second } = await mount('');

    // A newer read in another app doesn't cancel this one
    const read = first.fetch('/api/read', { abortKey: 'search' });
    const otherRead = second.fetch('/api/read', { abortKey: 'search' });
    expect((await read).error).toBeNull();
    expect((await otherRead).error).toBeNull();

    // A write in flight in another app doesn't drop this read
    const write = first.fetch('/api/write', { method: 'POST', abortKey: 'save' });
    const otherReadDuringWrite = second.fetch('/api/read', { abortKey: 'save' });
    expect((await write).error).toBeNull();
    expect((await otherReadDuringWrite).error).toBeNull();
  });

  it('aborts an in-flight read when the same trigger fires again', async () => {
    let calls = 0;
    worker.use(
      http.get('/api/slow', async () => {
        calls++;
        await delay(calls === 1 ? 200 : 0);
        return html(`response ${calls}`);
      }),
    );
    const aborted = vi.fn();
    const { $ } = await mount(
      `<button data-rz-fetch="click: /api/slow" data-rz-place="innerHTML: #out">Go</button><div id="out"></div>`,
      { setup: (a) => a.on('rz:fetch:abort', aborted) },
    );
    $('button').click();
    $('button').click();
    await expect.poll(() => $('#out').textContent).toBe('response 2');
    expect(aborted).toHaveBeenCalledOnce();
  });

  it('drops a second write while the first is in flight', async () => {
    let calls = 0;
    worker.use(
      http.post('/api/save', async () => {
        calls++;
        await delay(100);
        return html('saved');
      }),
    );
    const ends = vi.fn();
    const { $ } = await mount(
      `<button data-rz-fetch="click: POST /api/save">Save</button>`,
      { setup: (a) => a.on('rz:fetch:end', ends) },
    );
    $('button').click();
    $('button').click();
    await expect.poll(() => ends.mock.calls.length).toBe(1);
    expect(calls).toBe(1);
  });

  it('drops a write from a re-attached trigger while its first write is in flight', async () => {
    let calls = 0;
    worker.use(
      http.post('/api/save', async () => {
        calls++;
        await delay(100);
        return html('saved');
      }),
    );
    const ends = vi.fn();
    const { app, $, root } = await mount(
      `<button data-rz-fetch="click: POST /api/save">Save</button>`,
      { setup: (a) => a.on('rz:fetch:end', ends) },
    );
    const button = $('button');
    button.click();

    // A request from the detached trigger is skipped, and its key must survive that
    button.remove();
    await app.fetch('/api/save', { method: 'POST', triggerEl: button });
    root.append(button);
    await nextFrame();
    button.click();

    await expect.poll(() => ends.mock.calls.length).toBe(1);
    expect(calls).toBe(1);
  });
});

describe('a write in flight under an abort key', () => {
  /** Serves a slow `POST /api/write` and a `GET /api/read`. Records each read served. */
  function serve() {
    const reads = vi.fn();
    worker.use(
      http.post('/api/write', async () => {
        await delay(100);
        return HttpResponse.json({ saved: true });
      }),
      http.get('/api/read', () => {
        reads();
        return HttpResponse.json({ ok: true });
      }),
    );
    return reads;
  }

  /** A request interceptor step that holds until `release()` is called. */
  function gate() {
    const { promise, resolve } = Promise.withResolvers<void>();
    return { held: promise, release: resolve };
  }

  it('survives a request that a :config listener moves onto its key', async () => {
    const reads = serve();
    const aborted = vi.fn();
    const { app } = await mount('', {
      setup: (a) => {
        a.on('rz:fetch:abort', aborted);
        a.on('rz:fetch:config', ({ detail: { config } }) => {
          if (config.url.endsWith('/api/read')) {
            config.abortKey = 'save';
          }
        });
      },
    });

    const write = app.fetch('/api/write', { method: 'POST', abortKey: 'save' });
    const read = app.fetch('/api/read');

    expect((await read).error?.code).toBe('CANCELED');
    expect((await write).error).toBeNull();
    expect(reads).not.toHaveBeenCalled();
    expect(aborted).toHaveBeenCalledOnce();
  });

  it('survives a request that a request interceptor moves onto its key', async () => {
    const reads = serve();
    const { app } = await mount('', {
      setup: (a) => {
        a.interceptor('request', (config) => {
          if (config.url.endsWith('/api/read')) {
            config.abortKey = 'save';
          }
        });
      },
    });

    const write = app.fetch('/api/write', { method: 'POST', abortKey: 'save' });
    const read = app.fetch('/api/read');

    expect((await read).error?.code).toBe('CANCELED');
    expect((await write).error).toBeNull();
    expect(reads).not.toHaveBeenCalled();
  });

  it('survives an earlier read whose slow interceptor finishes after it starts', async () => {
    const reads = serve();
    const { held, release } = gate();
    const sent = gate();
    const { app } = await mount('', {
      setup: (a) => {
        a.interceptor('request', async (config) => {
          if (config.method === 'GET') {
            await held;
          } else {
            sent.release();
          }
        });
      },
    });

    const read = app.fetch('/api/read', { abortKey: 'save' });
    const write = app.fetch('/api/write', { method: 'POST', abortKey: 'save' });
    await sent.held;
    await nextFrame();
    release();

    expect((await read).error?.code).toBe('CANCELED');
    expect((await write).error).toBeNull();
    expect(reads).not.toHaveBeenCalled();
  });

  it('survives a store pull that shares its key', async () => {
    const reads = serve();
    const { app } = await mount('', {
      plugins: [sync],
      setup: (a) => a.store('doc', {}, { url: '/api/read' }),
    });

    const write = app.fetch('/api/write', { method: 'POST', abortKey: 'save' });
    await app.stores.pull('doc', { abortKey: 'save' });

    expect((await write).error).toBeNull();
    expect(reads).not.toHaveBeenCalled();
  });
});

describe('a fetch trigger inside a disabled fieldset', () => {
  it('sends nothing', async () => {
    const served = vi.fn();
    worker.use(
      http.get('/api/thing', () => {
        served();
        return html('done');
      }),
    );
    const { $ } = await mount(`
      <fieldset disabled>
        <button data-rz-fetch="ping: /api/thing">Go</button>
      </fieldset>
    `);

    // A custom event, since the browser already blocks clicks on a disabled control
    $('button').dispatchEvent(new Event('ping'));
    await delay(50);

    expect(served).not.toHaveBeenCalled();
  });
});

describe('a native URL that changes after mount', () => {
  it('requests an anchor’s current href', async () => {
    const served = vi.fn();
    worker.use(
      http.get('/api/page/:n', ({ params }) => {
        served(params.n);
        return html('');
      }),
    );
    const { $ } = await mount(`<a href="/api/page/1" data-rz-fetch="click">Next</a>`);
    $('a').setAttribute('href', '/api/page/2');
    $('a').click();
    await expect.poll(() => served.mock.calls.length).toBe(1);
    expect(served).toHaveBeenCalledWith('2');
  });

  it('requests an href that rz-attr sets after mount', async () => {
    const served = vi.fn(() => html(''));
    worker.use(http.get('/api/x', served));
    const { $ } = await mount(
      `<div data-rz-scope="s">
        <a data-rz-attr="href: url" data-rz-fetch="click">Go</a>
      </div>`,
      { scopes: { s: () => ({ url: '/api/x' }) } },
    );
    // Keeps the test frame in place if rz-fetch didn't bind and the click would navigate
    const stay = (e: Event) => e.preventDefault();
    document.addEventListener('click', stay, { once: true });
    $('a').click();
    await expect.poll(() => served.mock.calls.length).toBe(1);
  });

  it('requests a form’s current action', async () => {
    const served = vi.fn();
    worker.use(
      http.post('/api/save/:n', ({ params }) => {
        served(params.n);
        return html('');
      }),
    );
    const { $ } = await mount(
      `<form action="/api/save/1" method="post" data-rz-fetch="submit">
        <button>Save</button>
      </form>`,
    );
    $('form').setAttribute('action', '/api/save/2');
    $('button').click();
    await expect.poll(() => served.mock.calls.length).toBe(1);
    expect(served).toHaveBeenCalledWith('2');
  });
});
