import { describe, expect, it, vi } from 'vite-plus/test';
import { dispatch, reactive, signal } from '../../../src/index';
import type { ScopeSetup } from '../../../src/types';
import { mount, nextFrame } from '../helpers/mount';
import { HttpResponse, http, worker } from '../helpers/network';

describe('state bindings', () => {
  it('writes scope state as text and updates it on change', async () => {
    const state = reactive({ name: 'Ada' });
    const { $ } = await mount(
      `<div data-rz-scope="profile"><span data-rz-text="name"></span></div>`,
      { scopes: { profile: () => state } },
    );
    expect($('span').textContent).toBe('Ada');
    state.name = 'Grace';
    expect($('span').textContent).toBe('Grace');
  });

  it('reads a store field with @', async () => {
    const { app, $ } = await mount(`<span data-rz-text="@user.name"></span>`, {
      stores: { user: { name: 'Ada' } },
    });
    expect($('span').textContent).toBe('Ada');
    app.stores.get('user')!.name = 'Grace';
    expect($('span').textContent).toBe('Grace');
  });

  it('removes an attribute for false and sets it empty for true', async () => {
    const state = reactive({ off: true });
    const { $ } = await mount(
      `<div data-rz-scope="s"><button data-rz-attr="disabled: off"></button></div>`,
      { scopes: { s: () => state } },
    );
    expect($('button').getAttribute('disabled')).toBe('');
    state.off = false;
    expect($('button').hasAttribute('disabled')).toBe(false);
  });

  it('writes aria-* booleans as "true" and "false"', async () => {
    const state = reactive({ open: false });
    const { $ } = await mount(
      `<div data-rz-scope="s"><button data-rz-attr="aria-expanded: open"></button></div>`,
      { scopes: { s: () => state } },
    );
    expect($('button').getAttribute('aria-expanded')).toBe('false');
    state.open = true;
    expect($('button').getAttribute('aria-expanded')).toBe('true');
  });

  it('toggles each class on the left by the state on the right', async () => {
    const state = reactive({ chosen: false });
    const { $ } = await mount(
      `<div data-rz-scope="s"><p class="keep" data-rz-class="active selected: chosen"></p></div>`,
      { scopes: { s: () => state } },
    );
    state.chosen = true;
    expect([...$('p').classList]).toEqual(['keep', 'active', 'selected']);
    state.chosen = false;
    expect([...$('p').classList]).toEqual(['keep']);
  });

  it('removes an rz-style property for false, as rz-attr does', async () => {
    const state = reactive<{ color: string | false; theme: object }>({
      color: 'red',
      theme: { backgroundColor: 'blue', '--gap': '4px' },
    });
    const { $ } = await mount(
      `<div data-rz-scope="s">
        <p data-rz-style="color: color"></p>
        <i data-rz-style="theme"></i>
      </div>`,
      { scopes: { s: () => state } },
    );
    expect($('p').style.color).toBe('red');
    expect($('i').style.getPropertyValue('--gap')).toBe('4px');

    state.color = false;
    state.theme = { backgroundColor: false, '--gap': false };
    expect($('p').style.color).toBe('');
    expect($('i').getAttribute('style') ?? '').toBe('');
  });

  it('writes an array bound to rz-class as a class list, dropping falsy entries', async () => {
    const state = reactive<{ classes: Array<string | false | null> }>({
      classes: ['a', false, 'b', null, ''],
    });
    const { $ } = await mount(
      `<div data-rz-scope="s"><p class="keep" data-rz-class="classes"></p></div>`,
      { scopes: { s: () => state } },
    );
    expect([...$('p').classList]).toEqual(['keep', 'a', 'b']);

    state.classes = ['c'];
    expect([...$('p').classList]).toEqual(['keep', 'c']);
  });

  it('renders a plain field once without updating it', async () => {
    let count = 1;
    const { $ } = await mount(
      `<div data-rz-scope="s"><span data-rz-text="count"></span></div>`,
      { scopes: { s: () => ({ count }) } },
    );
    count = 2;
    expect($('span').textContent).toBe('1');
  });
});

describe('rz-model', () => {
  it('binds a text input both ways through a signal getter and setter', async () => {
    const query = signal('a');
    const { $ } = await mount(
      `<div data-rz-scope="s"><input data-rz-model="query"></div>`,
      {
        scopes: {
          s: () => ({
            get query() {
              return query();
            },
            set query(v: string) {
              query(v);
            },
          }),
        },
      },
    );
    const input = $<HTMLInputElement>('input');
    expect(input.value).toBe('a');

    input.value = 'typed';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    expect(query()).toBe('typed');

    query('set');
    expect(input.value).toBe('set');
  });

  it('binds a checkbox on change', async () => {
    const state = reactive({ done: false });
    const { $ } = await mount(
      `<div data-rz-scope="s"><input type="checkbox" data-rz-model="done"></div>`,
      { scopes: { s: () => state } },
    );
    const box = $<HTMLInputElement>('input');
    box.click();
    expect(state.done).toBe(true);
  });
});

describe('rz-on', () => {
  it('calls a scope method with the handler context', async () => {
    const save = vi.fn();
    const { $ } = await mount(
      `<div data-rz-scope="s"><button data-rz-on="click: save">Save</button></div>`,
      { scopes: { s: () => ({ save }) } },
    );
    $('button').click();
    expect(save).toHaveBeenCalledOnce();
    const [ctx] = save.mock.calls[0]!;
    expect(ctx.el).toBe($('button'));
    expect(ctx.e).toBeInstanceOf(MouseEvent);
    expect(ctx.render).toEqual({ item: null, index: null });
  });

  it('applies prevent and once', async () => {
    const send = vi.fn();
    const { $ } = await mount(
      `<div data-rz-scope="s"><form data-rz-on="submit|prevent.once: send"><button>Go</button></form></div>`,
      { scopes: { s: () => ({ send }) } },
    );
    const form = $<HTMLFormElement>('form');
    const first = new SubmitEvent('submit', { bubbles: true, cancelable: true });
    form.dispatchEvent(first);
    form.dispatchEvent(new SubmitEvent('submit', { bubbles: true, cancelable: true }));
    expect(first.defaultPrevented).toBe(true);
    expect(send).toHaveBeenCalledOnce();
  });

  it('filters keys with key-[]', async () => {
    const submit = vi.fn();
    const { $ } = await mount(
      `<div data-rz-scope="s"><input data-rz-on="keydown|key-[enter]: submit"></div>`,
      { scopes: { s: () => ({ submit }) } },
    );
    const input = $('input');
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(submit).toHaveBeenCalledOnce();
  });

  it('calls a method at a nested path with this as the object holding it', async () => {
    const actions = {
      saved: 0,
      save(this: { saved: number }) {
        this.saved++;
      },
    };
    const { app, $ } = await mount(
      `<div data-rz-scope="s">
        <button class="scope" data-rz-on="click: actions.save"></button>
        <button class="store" data-rz-on="click: @cart.api.load"></button>
      </div>`,
      {
        scopes: { s: () => ({ actions }) },
        stores: {
          cart: {
            api: {
              calls: 0,
              load(this: { calls: number }) {
                this.calls++;
              },
            },
          },
        },
      },
    );
    $('.scope').click();
    $('.store').click();
    expect(actions.saved).toBe(1);
    expect(app.stores.get('cart')!.api.calls).toBe(1);
  });

  it('calls an item method through ~item with this as the item, in and out of a scope', async () => {
    const item = () => ({
      done: false,
      toggle(this: { done: boolean }) {
        this.done = !this.done;
      },
    });
    const { $ } = await mount(
      `<ul data-rz-scope="s">
        <template data-rz-render="items"><li class="scoped" data-rz-on="click: ~item.toggle" data-rz-text="~item.done"></li></template>
      </ul>
      <ol>
        <template data-rz-render="@list.items"><li class="global" data-rz-on="click: ~item.toggle" data-rz-text="~item.done"></li></template>
      </ol>`,
      {
        scopes: { s: () => ({ items: reactive([item()]) }) },
        stores: { list: { items: [item()] } },
      },
    );
    $('.scoped').click();
    $('.global').click();
    expect($('.scoped').textContent).toBe('true');
    expect($('.global').textContent).toBe('true');
  });

  it('calls the current item after a keyed instance swaps it', async () => {
    const hit = function (this: { hits: number }) {
      this.hits++;
    };
    const first = { id: 1, hits: 0, hit };
    const next = { id: 1, hits: 0, hit };
    const state = reactive({ items: [first] });
    const { $ } = await mount(
      `<ul data-rz-scope="s"><template data-rz-render="items" data-rz-key="id"><li data-rz-on="click: ~item.hit"></li></template></ul>`,
      { scopes: { s: () => state } },
    );
    const li = $('li');
    state.items = [next];
    expect($('li')).toBe(li);
    li.click();
    expect(next.hits).toBe(1);
    expect(first.hits).toBe(0);
  });
});

describe('scope lifecycle', () => {
  it('runs setup, connect, and disconnect in order and aborts term on teardown', async () => {
    const order: string[] = [];
    let term: AbortSignal | undefined;
    const { $ } = await mount(`<div id="host" data-rz-scope="s"></div>`, {
      scopes: {
        s: (ctx) => {
          order.push('setup');
          term = ctx.term;
          return {
            connect: () => order.push('connect'),
            disconnect: () => order.push('disconnect'),
          };
        },
      },
    });
    expect(order).toEqual(['setup', 'connect']);

    $('#host').remove();
    await nextFrame();
    expect(order).toEqual(['setup', 'connect', 'disconnect']);
    expect(term?.aborted).toBe(true);
  });

  it('binds a scope inserted after start', async () => {
    const { root } = await mount(`<div></div>`, {
      scopes: { late: () => ({ msg: 'hi' }) },
    });
    root.insertAdjacentHTML(
      'beforeend',
      `<div data-rz-scope="late"><span data-rz-text="msg"></span></div>`,
    );
    await expect.poll(() => root.querySelector('span')?.textContent).toBe('hi');
  });

  it('leaves a region unbound when setup throws, and logs an error', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { $ } = await mount(
      `<div data-rz-scope="broken"><span data-rz-text="missing">static</span></div>`,
      {
        scopes: {
          broken: () => {
            throw new Error('boom');
          },
        },
      },
    );
    expect($('span').textContent).toBe('static');
    expect(error).toHaveBeenCalledOnce();
    expect(warn).not.toHaveBeenCalled();
  });
});

describe('re-scanned elements', () => {
  /**
   * Adds `html` inside a new wrapper in one task. The observer then mounts the
   * wrapper's subtree and the inner element again, as two mutations.
   */
  function addTwice(root: HTMLElement, html: string) {
    const wrapper = document.createElement('section');
    root.append(wrapper);
    wrapper.innerHTML = html;
  }

  it('mount a mounted directive that bound nothing once, warning once', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { root } = await mount('');

    addTwice(root, '<div data-rz-fetch="click"></div>');
    await nextFrame();

    expect(warn).toHaveBeenCalledOnce();
    expect(warn.mock.calls[0]![0]).toMatch(/^\[Rouse\] rz-fetch: no URL found/);
  });

  it('bind a global element that bound nothing once, warning once', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { root } = await mount('');

    addTwice(root, '<div data-rz-attr="class: on"></div>');
    await nextFrame();

    expect(warn).toHaveBeenCalledOnce();
    expect(warn.mock.calls[0]![0]).toBe(
      "[Rouse] rz-attr: 'class' belongs on data-rz-class. Ignoring.",
    );
  });

  it('bind a scoped element that bound nothing once, warning once', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { $ } = await mount('<div data-rz-scope="s"></div>', {
      scopes: { s: () => ({}) },
    });

    addTwice($('div'), '<div data-rz-attr="class: on"></div>');
    await nextFrame();

    expect(warn).toHaveBeenCalledOnce();
  });

  it('rebind a scoped element that bound nothing once its markup is fixed and re-inserted', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { $ } = await mount(
      '<div data-rz-scope="s"><span data-rz-attr="class: msg"></span></div>',
      { scopes: { s: () => ({ msg: 'hi' }) } },
    );
    const host = $('div');
    const span = $('span');

    span.remove();
    await nextFrame();
    span.setAttribute('data-rz-attr', 'title: msg');
    host.append(span);

    await expect.poll(() => span.getAttribute('title')).toBe('hi');
  });
});

describe('rz-on outside a scope', () => {
  it('hears :start from a ready fetch added with it', async () => {
    worker.use(http.get('/api/thing', () => HttpResponse.json({ ok: true })));
    const started = vi.fn();
    const ended = vi.fn();
    const { app } = await mount('<div id="out"></div>', {
      stores: { ui: { started, ended } },
    });

    app.place(
      '#out',
      'innerHTML',
      `<div data-rz-on="rz:fetch:start: @ui.started, rz:fetch:end: @ui.ended">
        <button data-rz-fetch="ready: /api/thing">Go</button>
      </div>`,
    );

    await expect.poll(() => ended.mock.calls.length).toBe(1);
    expect(started).toHaveBeenCalledOnce();
  });

  it('hears events from a scope added with it, during setup and connect()', async () => {
    worker.use(http.get('/api/thing', () => HttpResponse.json({ ok: true })));
    const ui = { connected: vi.fn(), hello: vi.fn(), started: vi.fn(), ended: vi.fn() };
    const child: ScopeSetup = ({ host, app }) => {
      void app.fetch('/api/thing', { triggerEl: host, indicator: null });
      return { connect: () => void dispatch(host, 'hello') };
    };
    const { app } = await mount('<div id="out"></div>', {
      scopes: { child },
      stores: { ui },
    });

    app.place(
      '#out',
      'innerHTML',
      `<div data-rz-on="rz:scope:connect: @ui.connected, hello: @ui.hello, rz:fetch:start: @ui.started, rz:fetch:end: @ui.ended">
        <div data-rz-scope="child"></div>
      </div>`,
    );

    // Waits for the response, so the request can't reach the next test's handler
    await expect.poll(() => ui.ended.mock.calls.length).toBe(1);
    expect(ui.started).toHaveBeenCalledOnce();
    expect(ui.connected).toHaveBeenCalledOnce();
    expect(ui.hello).toHaveBeenCalledOnce();
  });

  it('fills an rz-model input before a ready fetch on it reads the value', async () => {
    const sent = vi.fn();
    worker.use(
      http.get('/api/thing', ({ request }) => {
        sent(new URL(request.url).searchParams.get('q'));
        return HttpResponse.json({ ok: true });
      }),
    );
    const { app } = await mount('<div id="out"></div>', {
      stores: { form: { q: 'rouse' } },
    });

    app.place(
      '#out',
      'innerHTML',
      `<input name="q" data-rz-model="@form.q" data-rz-fetch="ready: /api/thing">`,
    );

    await expect.poll(() => sent.mock.calls).toEqual([['rouse']]);
  });
});
