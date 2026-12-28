import { describe, expect, it, vi } from 'vite-plus/test';
import { delay, HttpResponse, http, worker } from '../helpers/network';
import { mount as mountCore } from '../helpers/mount';
import { sync } from '../../../src/plugins/sync';

const mount: typeof mountCore = (html, options) =>
  mountCore(html, { ...options, plugins: [sync] });

describe('store push', () => {
  it('sends the whole store as a merge-patch PATCH', async () => {
    let request: Request | undefined;
    let body: unknown;
    worker.use(
      http.patch('/api/cart', async ({ request: r }) => {
        request = r;
        body = await r.json();
        return HttpResponse.json({});
      }),
    );
    const { app } = await mount('', {
      setup: (a) =>
        a.store('cart', { items: [] as number[], note: '' }, { url: '/api/cart' }),
    });
    app.stores.get('cart')!.items.push(1);
    await app.stores.push('cart');

    expect(request!.headers.get('Content-Type')).toBe('application/merge-patch+json');
    expect(body).toEqual({ items: [1], note: '' });
    expect(app.stores.isDirty('cart')).toBe(false);
  });

  describe('Content-Type', () => {
    /** Mounts a synced store and returns a function that pushes it and reads the header. */
    async function mountPush(
      script: string,
      config?: { headers: Record<string, string> },
    ) {
      let contentType: string | null = null;
      worker.use(
        http.patch('/api/s', ({ request }) => {
          contentType = request.headers.get('Content-Type');
          return HttpResponse.json({});
        }),
      );
      const { app } = await mount(
        `<script type="application/json" data-rz-store="s: /api/s" ${script}>{}</script>`,
        { config },
      );
      return async (options?: { headers: Record<string, string> }) => {
        await app.stores.push('s', options);
        return contentType;
      };
    }

    it('ignores an app-wide Content-Type in any case', async () => {
      const push = await mountPush('', {
        headers: { 'content-type': 'application/json', 'X-App': '1' },
      });
      expect(await push()).toBe('application/merge-patch+json');
    });

    it('takes a Content-Type from rz-headers over an app-wide one', async () => {
      const push = await mountPush('data-rz-headers="content-type: application/json"', {
        headers: { 'Content-Type': 'text/plain' },
      });
      expect(await push()).toBe('application/json');
    });

    it('takes a Content-Type from push() options', async () => {
      const push = await mountPush('');
      expect(await push({ headers: { 'Content-Type': 'application/json' } })).toBe(
        'application/json',
      );
    });
  });

  it('sends nothing when a rz:push:config listener cancels', async () => {
    let served = 0;
    worker.use(
      http.patch('/api/cart', () => {
        served++;
        return HttpResponse.json({});
      }),
    );
    const events: string[] = [];
    const { app } = await mount('', {
      setup: (a) => {
        a.store('cart', { count: 0 }, { url: '/api/cart' });
        for (const phase of ['config', 'start', 'success', 'error', 'abort', 'end']) {
          a.on(`rz:push:${phase}`, () => events.push(phase));
        }
        a.on('rz:push:config', (e) => e.preventDefault());
      },
    });
    app.stores.get('cart')!.count = 1;
    await app.stores.push('cart');

    expect(events).toEqual(['config']);
    expect(served).toBe(0);
    expect(app.stores.isDirty('cart')).toBe(true);
    expect(app.stores.status('cart')!.syncing).toBe(false);
  });

  it('keeps data and dirty state on failure and sets status.error', async () => {
    worker.use(http.patch('/api/cart', () => new HttpResponse(null, { status: 500 })));
    const { app } = await mount('', {
      setup: (a) => a.store('cart', { count: 0 }, { url: '/api/cart' }),
    });
    const cart = app.stores.get('cart')!;
    cart.count = 5;
    await app.stores.push('cart');

    expect(cart.count).toBe(5);
    expect(app.stores.isDirty('cart')).toBe(true);
    expect(app.stores.status('cart')!.error?.code).toBe(500);

    expect(app.stores.revert('cart')).toBe(true);
    expect(cart.count).toBe(0);
  });

  it('records an unparseable URL as INVALID_REQUEST', async () => {
    const { app } = await mount('', {
      setup: (a) => a.store('cart', { count: 0 }, { url: '/api/cart' }),
    });
    await app.stores.push('cart', { url: 'http://' });

    expect(app.stores.status('cart')!.error?.code).toBe('INVALID_REQUEST');
  });

  it('stays dirty after a failure when an error interceptor returns nothing', async () => {
    worker.use(http.patch('/api/cart', () => new HttpResponse(null, { status: 500 })));
    const events: string[] = [];
    const { app } = await mount('', {
      setup: (a) => {
        a.store('cart', { count: 0 }, { url: '/api/cart' });
        a.interceptor('error', () => {});
        for (const phase of ['success', 'error']) {
          a.on(`rz:push:${phase}`, () => events.push(phase));
        }
      },
    });
    app.stores.get('cart')!.count = 5;
    await app.stores.push('cart');

    expect(events).toEqual(['error']);
    expect(app.stores.isDirty('cart')).toBe(true);
    expect(app.stores.status('cart')!.error?.code).toBe(500);
  });

  it('holds a push made during another and sends one follow-up', async () => {
    const bodies: unknown[] = [];
    worker.use(
      http.patch('/api/n', async ({ request }) => {
        bodies.push(await request.json());
        await delay(50);
        return HttpResponse.json({});
      }),
    );
    const { app } = await mount('', {
      setup: (a) => a.store('n', { v: 0 }, { url: '/api/n' }),
    });
    const n = app.stores.get('n')!;
    n.v = 1;
    const first = app.stores.push('n');
    n.v = 2;
    void app.stores.push('n');
    n.v = 3;
    void app.stores.push('n');
    await first;
    await expect.poll(() => bodies.length).toBe(2);
    await delay(100);
    expect(bodies).toEqual([{ v: 1 }, { v: 3 }]);
  });

  it('autosaves on edit through a declarative store', async () => {
    const save = vi.fn();
    worker.use(
      http.patch('/api/user', async ({ request }) => {
        save(await request.json());
        return HttpResponse.json({});
      }),
    );
    const { app, $ } = await mount(`
      <script type="application/json" data-rz-store="user: /api/user"
        data-rz-push="edit-[@user]|debounce-[20ms]: @user">{ "name": "Ada" }</script>
      <input data-rz-model="@user.name">
    `);
    const input = $<HTMLInputElement>('input');
    expect(input.value).toBe('Ada');
    for (const value of ['G', 'Gr', 'Grace']) {
      input.value = value;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
    await expect.poll(() => save.mock.calls.length).toBe(1);
    expect(save).toHaveBeenCalledWith({ name: 'Grace' });
    await expect.poll(() => app.stores.isDirty('user')).toBe(false);
  });

  it('autosaves an edit back to the pre-push data made during a push', async () => {
    const bodies: unknown[] = [];
    const release = Promise.withResolvers<void>();
    worker.use(
      http.patch('/api/note', async ({ request }) => {
        bodies.push(await request.json());
        if (bodies.length === 1) {
          await release.promise;
        }
        return HttpResponse.json({});
      }),
    );
    const { app } = await mount(`
      <script type="application/json" data-rz-store="note: /api/note"
        data-rz-push="edit-[@note]|debounce-[20ms]: @note">{ "x": 1 }</script>
    `);
    const note = app.stores.get('note')!;
    note.x = 2;
    await expect.poll(() => bodies.length).toBe(1);

    // Back to the data the server held before the push in flight
    note.x = 1;
    await delay(50);
    release.resolve();

    await expect.poll(() => bodies).toEqual([{ x: 2 }, { x: 1 }]);
    await expect.poll(() => app.stores.status('note')!.syncing).toBe(false);
    expect(app.stores.isDirty('note')).toBe(false);
  });

  it('does not push for framework writes', async () => {
    const { app } = await mount(
      `<script type="application/json" data-rz-store="user: /api/user"
        data-rz-push="edit-[@user]: @user">{ "name": "Ada" }</script>`,
    );
    app.stores.deposit('user', { name: 'Grace' });
    app.stores.update('user', { name: 'Linus' });
    await delay(50);
    // An unmocked PATCH would fail the test in afterEach.
    expect(app.stores.get('user')!.name).toBe('Linus');
  });

  it('pushes a Date as its ISO string and tracks its changes', async () => {
    let body: unknown;
    worker.use(
      http.patch('/api/task', async ({ request }) => {
        body = await request.json();
        return HttpResponse.json({});
      }),
    );
    const { app } = await mount('', {
      setup: (a) => a.store('task', { due: new Date(0) }, { url: '/api/task' }),
    });
    expect(app.stores.isDirty('task')).toBe(false);

    app.stores.get('task')!.due = new Date(1000);
    await Promise.resolve();
    expect(app.stores.isDirty('task')).toBe(true);

    await app.stores.push('task');
    expect(body).toEqual({ due: '1970-01-01T00:00:01.000Z' });
    expect(app.stores.isDirty('task')).toBe(false);
  });
});

describe('store pull', () => {
  it('merges the response as JSON Merge Patch and reads clean', async () => {
    worker.use(
      http.get('/api/profile', () =>
        HttpResponse.json({ name: 'Grace', bio: null, tags: ['x'] }),
      ),
    );
    const { app } = await mount('', {
      setup: (a) =>
        a.store(
          'profile',
          { name: 'Ada', bio: 'old', tags: ['a', 'b'], role: 'admin' },
          { url: '/api/profile' },
        ),
    });
    await app.stores.pull('profile');

    const merged = { name: 'Grace', tags: ['x'], role: 'admin' };
    expect(app.stores.snapshot('profile')).toEqual(merged);
    expect(app.stores.baseline('profile')).toEqual(merged);
    expect(app.stores.isDirty('profile', 'name')).toBe(false);
    expect(app.stores.status('profile')!.lastSync).toBeGreaterThan(0);
  });

  it('sends no Rouse headers to another origin', async () => {
    let request: Request | undefined;
    worker.use(
      http.get('https://sync.other.test/profile', ({ request: r }) => {
        request = r;
        return HttpResponse.json({});
      }),
    );
    const { app } = await mount('', {
      setup: (a) =>
        a.store('profile', { name: 'Ada' }, { url: 'https://sync.other.test/profile' }),
    });
    await app.stores.pull('profile');

    expect(
      [...request!.headers.keys()].filter((key) => key.startsWith('rouse-')),
    ).toEqual([]);
  });

  it('reads clean after the server deletes a root with null', async () => {
    worker.use(http.get('/api/profile', () => HttpResponse.json({ bio: null })));
    const { app } = await mount('', {
      setup: (a) =>
        a.store('profile', { name: 'Ada', bio: 'old' }, { url: '/api/profile' }),
    });
    await app.stores.pull('profile');

    expect(app.stores.snapshot('profile')).toEqual({ name: 'Ada' });
    expect(Object.keys(app.stores.status('profile')!.dirtyRoots)).toEqual([]);
  });

  it('pulls on ready from markup and updates bindings', async () => {
    worker.use(http.get('/api/feed', () => HttpResponse.json({ title: 'fresh' })));
    const { $ } = await mount(`
      <script type="application/json" data-rz-store="feed: /api/feed"
        data-rz-pull="ready: @feed">{ "title": "stale" }</script>
      <h1 data-rz-text="@feed.title"></h1>
    `);
    await expect.poll(() => $('h1').textContent).toBe('fresh');
  });

  it('keeps unsaved edits and takes the server values as their baseline', async () => {
    worker.use(
      http.get('/api/profile', () =>
        HttpResponse.json({ name: 'Grace', bio: 'new', role: 'editor' }),
      ),
    );
    const { app } = await mount('', {
      setup: (a) =>
        a.store(
          'profile',
          { name: 'Ada', bio: 'old', role: 'admin' },
          { url: '/api/profile' },
        ),
    });
    const profile = app.stores.get('profile')!;
    profile.name = 'Mine';
    // Already what the server holds, so it reads clean after the pull
    profile.role = 'editor';
    await app.stores.pull('profile');

    expect(app.stores.snapshot('profile')).toEqual({
      name: 'Mine',
      bio: 'new',
      role: 'editor',
    });
    expect(app.stores.baseline('profile')).toEqual({
      name: 'Grace',
      bio: 'new',
      role: 'editor',
    });
    expect(Object.keys(app.stores.status('profile')!.dirtyRoots)).toEqual(['name']);

    app.stores.revert('profile', 'name');
    expect(profile.name).toBe('Grace');
  });

  it('skips the response when the user edits during the pull', async () => {
    worker.use(
      http.get('/api/doc', async () => {
        await delay(50);
        return HttpResponse.json({ text: 'server' });
      }),
    );
    const skipped = vi.fn();
    const { app } = await mount('', {
      setup: (a) => {
        a.store('doc', { text: 'initial' }, { url: '/api/doc' });
        a.on('rz:store:patch:skipped', skipped);
      },
    });
    const pending = app.stores.pull('doc');
    app.stores.get('doc')!.text = 'mine';
    await pending;

    expect(app.stores.get('doc')!.text).toBe('mine');
    expect(skipped).toHaveBeenCalledOnce();
  });

  it('applies a response to a store holding a Date', async () => {
    worker.use(http.get('/api/task', () => HttpResponse.json({ note: 'fresh' })));
    const skipped = vi.fn();
    const { app } = await mount('', {
      setup: (a) => {
        a.store('task', { due: new Date(0), note: 'stale' }, { url: '/api/task' });
        a.on('rz:store:patch:skipped', skipped);
      },
    });
    await app.stores.pull('task');

    expect(app.stores.get('task')!.note).toBe('fresh');
    expect(app.stores.isDirty('task')).toBe(false);
    expect(skipped).not.toHaveBeenCalled();
  });
});

describe('Rouse-Trigger on push and pull', () => {
  it('dispatches after the pull response patches the store', async () => {
    worker.use(
      http.get('/api/profile', () =>
        HttpResponse.json({ name: 'Grace' }, { headers: { 'Rouse-Trigger': 'pulled' } }),
      ),
    );
    const order: string[] = [];
    const { app } = await mount('', {
      setup: (a) => {
        a.store('profile', { name: 'Ada' }, { url: '/api/profile' });
        a.on('rz:pull:success', () => order.push('success'));
        a.on('rz:store:patch', () => order.push('patch'));
        a.on('pulled', () => order.push(`pulled ${app.stores.get('profile')!.name}`));
        a.on('rz:pull:end', () => order.push('end'));
      },
    });
    await app.stores.pull('profile');

    expect(order).toEqual(['success', 'patch', 'pulled Grace', 'end']);
  });

  it('dispatches when a rz:store:patch:before listener cancels the patch', async () => {
    worker.use(
      http.get('/api/profile', () =>
        HttpResponse.json({ name: 'Grace' }, { headers: { 'Rouse-Trigger': 'pulled' } }),
      ),
    );
    const pulled = vi.fn();
    const { app } = await mount('', {
      setup: (a) => {
        a.store('profile', { name: 'Ada' }, { url: '/api/profile' });
        a.on('rz:store:patch:before', (e) => e.preventDefault());
        a.on('pulled', pulled);
      },
    });
    await app.stores.pull('profile');

    expect(app.stores.get('profile')!.name).toBe('Ada');
    expect(pulled).toHaveBeenCalledOnce();
  });

  it('dispatches for a push that a newer request superseded', async () => {
    worker.use(
      http.patch('/api/doc', async () => {
        await delay(50);
        return HttpResponse.json({}, { headers: { 'Rouse-Trigger': 'saved' } });
      }),
      http.get('/api/doc', () => HttpResponse.json({})),
    );
    const order: string[] = [];
    const { app } = await mount('', {
      setup: (a) => {
        a.store('doc', { text: 'a' }, { url: '/api/doc' });
        a.on('saved', () => order.push('saved'));
        a.on('rz:push:end', () => order.push('push end'));
      },
    });
    app.stores.get('doc')!.text = 'b';
    const push = app.stores.push('doc');
    await app.stores.pull('doc');
    await push;

    expect(order).toEqual(['saved', 'push end']);
  });

  it('skips a canceled pull', async () => {
    worker.use(
      http.get('/api/doc', async () => {
        await delay(50);
        return HttpResponse.json({}, { headers: { 'Rouse-Trigger': 'pulled' } });
      }),
    );
    const pulled = vi.fn();
    const { app } = await mount('', {
      setup: (a) => {
        a.store('doc', { text: 'a' }, { url: '/api/doc' });
        a.on('pulled', pulled);
      },
    });
    const first = app.stores.pull('doc');
    await app.stores.pull('doc');
    await first;

    // The newer pull aborts the first, so only one response arrives
    expect(pulled).toHaveBeenCalledOnce();
  });
});

describe('a payload rewritten in rz:store:patch:before', () => {
  const dirtyRoots = (app: { stores: { status(name: string): any } }, name: string) =>
    Object.keys(app.stores.status(name)!.dirtyRoots);

  /** Mounts a synced store whose pull response `rewrite` edits, and records each push body. */
  async function mountProfile(rewrite: (payload: any) => void) {
    const pushed: unknown[] = [];
    worker.use(
      http.get('/api/profile', () => HttpResponse.json({ name: 'Grace', bio: 'new' })),
      http.patch('/api/profile', async ({ request }) => {
        pushed.push(await request.json());
        return HttpResponse.json({});
      }),
    );
    const { app } = await mount('', {
      setup: (a) => {
        a.store('profile', { name: 'Ada', bio: 'old' }, { url: '/api/profile' });
        a.on('rz:store:patch:before', (e) => {
          if (e.detail.operation === 'pull') {
            rewrite(e.detail.payload);
          }
        });
      },
    });
    return { app, pushed };
  }

  it('reads a rewritten pull value dirty until it is pushed', async () => {
    const { app, pushed } = await mountProfile((payload) => {
      payload.name = 'GRACE';
    });
    await app.stores.pull('profile');

    expect(app.stores.snapshot('profile')).toEqual({ name: 'GRACE', bio: 'new' });
    expect(app.stores.baseline('profile')).toEqual({ name: 'Grace', bio: 'new' });
    expect(dirtyRoots(app, 'profile')).toEqual(['name']);

    await app.stores.push('profile');
    expect(pushed).toEqual([{ name: 'GRACE', bio: 'new' }]);
    expect(app.stores.isDirty('profile')).toBe(false);
  });

  it('reads a rewritten push response value dirty until the next push', async () => {
    const pushed: unknown[] = [];
    worker.use(
      http.patch('/api/post', async ({ request }) => {
        pushed.push(await request.json());
        return HttpResponse.json(pushed.length === 1 ? { id: 7, slug: 'hello' } : {});
      }),
    );
    const { app } = await mount('', {
      setup: (a) => {
        a.store('post', { id: 0, slug: '' }, { url: '/api/post' });
        a.on('rz:store:patch:before', (e) => {
          if ('slug' in e.detail.payload) {
            e.detail.payload.slug = e.detail.payload.slug.toUpperCase();
          }
        });
      },
    });
    app.stores.get('post')!.slug = 'Hello';
    await app.stores.push('post');

    expect(app.stores.snapshot('post')).toEqual({ id: 7, slug: 'HELLO' });
    expect(dirtyRoots(app, 'post')).toEqual(['slug']);

    await app.stores.push('post');
    expect(pushed).toEqual([
      { id: 0, slug: 'Hello' },
      { id: 7, slug: 'HELLO' },
    ]);
    expect(app.stores.isDirty('post')).toBe(false);
  });

  it('reads a rewritten deposit value dirty', async () => {
    const { app } = await mount('', {
      stores: { s: { a: 1, b: 1 } },
      setup: (a) =>
        a.on('rz:store:patch:before', (e) => {
          e.detail.payload.a = 3;
        }),
    });
    app.stores.deposit('s', { a: 2, b: 2 });

    expect(app.stores.snapshot('s')).toEqual({ a: 3, b: 2 });
    expect(app.stores.baseline('s')).toEqual({ a: 2, b: 2 });
    expect(dirtyRoots(app, 's')).toEqual(['a']);
  });

  it('keeps the store value of a key removed from a pull and pushes it', async () => {
    const { app, pushed } = await mountProfile((payload) => {
      delete payload.name;
    });
    await app.stores.pull('profile');

    expect(app.stores.snapshot('profile')).toEqual({ name: 'Ada', bio: 'new' });
    expect(dirtyRoots(app, 'profile')).toEqual(['name']);

    await app.stores.push('profile');
    expect(pushed).toEqual([{ name: 'Ada', bio: 'new' }]);
  });

  it('keeps a local edit to a key removed from a pull', async () => {
    const { app } = await mountProfile((payload) => {
      delete payload.name;
    });
    app.stores.get('profile')!.name = 'Mine';
    await app.stores.pull('profile');

    expect(app.stores.snapshot('profile')).toEqual({ name: 'Mine', bio: 'new' });
    expect(app.stores.baseline('profile')).toEqual({ name: 'Grace', bio: 'new' });
    expect(dirtyRoots(app, 'profile')).toEqual(['name']);
  });
});

describe('store status and dirty tracking', () => {
  it('reports dirty roots a microtask after an edit', async () => {
    const { app } = await mount('', { stores: { s: { a: 1, b: { c: 2 } } } });
    const s = app.stores.get('s')!;
    s.b.c = 3;
    await Promise.resolve();
    expect(app.stores.isDirty('s')).toBe(true);
    expect(Object.keys(app.stores.status('s')!.dirtyRoots)).toEqual(['b']);
    expect(app.stores.isDirty('s', 'a')).toBe(false);

    s.b.c = 2;
    await Promise.resolve();
    expect(app.stores.isDirty('s')).toBe(false);
  });

  it('reads clean after an edit inside an object moved to another root', async () => {
    const { app } = await mount('', {
      stores: { s: { saved: { name: 'a' }, draft: { name: 'b' } } },
    });
    const s = app.stores.get('s')!;
    s.draft = s.saved;
    s.saved = { name: 'a' };
    await Promise.resolve();
    expect(Object.keys(app.stores.status('s')!.dirtyRoots)).toEqual(['draft']);

    s.draft.name = 'b';
    await Promise.resolve();
    expect(app.stores.isDirty('s')).toBe(false);
  });

  it('rechecks every root that holds an edited object', async () => {
    const { app } = await mount('', {
      stores: { s: { saved: { name: 'a' }, draft: { name: 'b' } } },
    });
    const s = app.stores.get('s')!;
    s.draft = s.saved;
    await Promise.resolve();

    s.draft.name = 'b';
    await Promise.resolve();
    expect(Object.keys(app.stores.status('s')!.dirtyRoots)).toEqual(['saved']);
  });

  it('marks deposited keys synced and keeps unsaved edits in the others', async () => {
    const { app } = await mount('', { stores: { s: { a: 1, b: 1, c: 1 } } });
    const s = app.stores.get('s')!;
    s.a = 2;
    s.b = 2;
    await Promise.resolve();

    app.stores.deposit('s', { a: 3, c: null });

    expect(Object.keys(app.stores.status('s')!.dirtyRoots)).toEqual(['b']);
    expect(app.stores.baseline('s')).toEqual({ a: 3, b: 1 });
  });

  it('binds status fields in markup', async () => {
    worker.use(
      http.patch('/api/s', async () => {
        await delay(50);
        return HttpResponse.json({});
      }),
    );
    const { app, $ } = await mount(
      `<button data-rz-attr="disabled: @s::status.syncing"></button>
       <span data-rz-class="unsaved: @s::status.dirty"></span>`,
      { setup: (a) => a.store('s', { v: 0 }, { url: '/api/s' }) },
    );
    app.stores.get('s')!.v = 1;
    await expect.poll(() => $('span').classList.contains('unsaved')).toBe(true);

    const pushed = app.stores.push('s');
    await expect.poll(() => $('button').hasAttribute('disabled')).toBe(true);
    await pushed;
    expect($('button').hasAttribute('disabled')).toBe(false);
    expect($('span').classList.contains('unsaved')).toBe(false);
  });

  it('re-seeds a declarative store when its script is replaced', async () => {
    const { app, root, $ } = await mount(`
      <script type="application/json" data-rz-store="cart">{ "n": 1 }</script>
      <b data-rz-text="@cart.n"></b>
    `);
    app.stores.get('cart')!.n = 9;
    $('script').remove();
    root.insertAdjacentHTML(
      'afterbegin',
      `<script type="application/json" data-rz-store="cart">{ "n": 2 }</script>`,
    );
    await expect.poll(() => $('b').textContent).toBe('2');
    expect(app.stores.isDirty('cart')).toBe(false);
  });
});
