import { describe, expect, it, vi } from 'vite-plus/test';
import { batch, reactive } from '../../../src/index';
import { mount, nextMicrotask } from '../helpers/mount';
import { delay, HttpResponse, http, worker } from '../helpers/network';

const texts = (root: Element, selector = 'li') =>
  [...root.querySelectorAll(selector)].map((el) => el.textContent);

describe('rz-render', () => {
  it('renders one instance per array item and follows mutations', async () => {
    const items = reactive([{ title: 'a' }, { title: 'b' }]);
    const { root } = await mount(
      `<ul data-rz-scope="s"><template data-rz-render="items"><li data-rz-text="~item.title"></li></template></ul>`,
      { scopes: { s: () => ({ items }) } },
    );
    expect(texts(root)).toEqual(['a', 'b']);

    items.push({ title: 'c' });
    items.shift();
    expect(texts(root)).toEqual(['b', 'c']);

    items[0] = { title: 'd' };
    expect(texts(root)).toEqual(['d', 'c']);
  });

  it('keeps each keyed instance’s DOM node across a reorder', async () => {
    const items = reactive([
      { id: 1, title: 'a' },
      { id: 2, title: 'b' },
    ]);
    const { root } = await mount(
      `<ul data-rz-scope="s"><template data-rz-render="items" data-rz-key="id"><li data-rz-text="~item.title"></li></template></ul>`,
      { scopes: { s: () => ({ items }) } },
    );
    const [first, second] = root.querySelectorAll('li');
    items.reverse();
    const [nowFirst, nowSecond] = root.querySelectorAll('li');
    expect(nowFirst).toBe(second);
    expect(nowSecond).toBe(first);
    expect(texts(root)).toEqual(['b', 'a']);
  });

  it('tracks only the source, not the key fields it reads while reconciling', async () => {
    const items = reactive([
      { id: 1, title: 'a' },
      { id: 2, title: 'b' },
    ]);
    const { root } = await mount(
      `<ul data-rz-scope="s"><template data-rz-render="items" data-rz-key="id"><li data-rz-text="~item.id"></li></template></ul>`,
      { scopes: { s: () => ({ items }) } },
    );
    const [first] = root.querySelectorAll('li');
    items[0]!.id = 3;
    expect(root.querySelector('li')).toBe(first);
    expect(texts(root)).toEqual(['3', '2']);
  });

  it('updates ~item::position after a reorder', async () => {
    const items = reactive([{ id: 'x' }, { id: 'y' }]);
    const { root } = await mount(
      `<ul data-rz-scope="s"><template data-rz-render="items" data-rz-key="id"><li><b data-rz-text="~item::position"></b><i data-rz-text="~item.id"></i></li></template></ul>`,
      { scopes: { s: () => ({ items }) } },
    );
    items.reverse();
    expect(texts(root, 'li')).toEqual(['1y', '2x']);
  });

  it('renders n copies in number mode and toggles in boolean mode', async () => {
    const state = reactive({ n: 2, show: false });
    const { root } = await mount(
      `<div data-rz-scope="s">
        <template data-rz-render="n"><i></i></template>
        <template data-rz-render="show"><p>shown</p></template>
      </div>`,
      { scopes: { s: () => state } },
    );
    expect(root.querySelectorAll('i')).toHaveLength(2);
    expect(root.querySelector('p')).toBeNull();

    state.n = 0;
    state.show = true;
    expect(root.querySelectorAll('i')).toHaveLength(0);
    expect(root.querySelector('p')?.textContent).toBe('shown');
  });

  it('calls an item function in a binding with this as the item', async () => {
    const { root } = await mount(
      `<ul><template data-rz-render="@people.list"><li data-rz-text="~item.label"></li></template></ul>`,
      {
        stores: {
          people: {
            list: [
              {
                name: 'Ada',
                label(this: { name: string }) {
                  return this.name.toUpperCase();
                },
              },
            ],
          },
        },
      },
    );
    expect(texts(root)).toEqual(['ADA']);
  });

  it('reads an item by index from a store after a reorder', async () => {
    const { app, $ } = await mount(`<span data-rz-text="@list.items.0.name"></span>`, {
      stores: { list: { items: [{ name: 'a' }, { name: 'b' }] } },
    });
    app.stores.get('list')!.items.reverse();
    expect($('span').textContent).toBe('b');
  });

  it('keeps nested scopes and mounted directives in a keyed instance across a reorder', async () => {
    const requested = vi.fn();
    worker.use(
      http.get('/api/row', () => {
        requested();
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const setup = vi.fn(() => ({}));
    const items = reactive([{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }]);
    await mount(
      `<ul data-rz-scope="s"><template data-rz-render="items" data-rz-key="id">
        <li><section data-rz-scope="row" data-rz-fetch="ready: /api/row" data-rz-place="null"></section></li>
      </template></ul>`,
      { scopes: { s: () => ({ items }), row: setup } },
    );
    await expect.poll(() => requested).toHaveBeenCalledTimes(4);
    expect(setup).toHaveBeenCalledTimes(4);

    items.reverse();
    await delay(30);
    expect(setup).toHaveBeenCalledTimes(4);
    expect(requested).toHaveBeenCalledTimes(4);
  });

  it('removes a keyed instance without moving the instances after it', async () => {
    const items = reactive([{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }]);
    const { $ } = await mount(
      `<ul data-rz-scope="s"><template data-rz-render="items" data-rz-key="id"><li data-rz-text="~item.id"></li></template></ul>`,
      { scopes: { s: () => ({ items }) } },
    );
    const observer = new MutationObserver(() => {});
    observer.observe($('ul'), { childList: true });
    items.shift();
    const records = observer.takeRecords();
    observer.disconnect();

    const elements = (nodes: NodeList[]) =>
      nodes.flatMap((list) => [...list]).filter((n) => n.nodeType === Node.ELEMENT_NODE);
    expect(elements(records.map((r) => r.removedNodes))).toHaveLength(1);
    expect(elements(records.map((r) => r.addedNodes))).toHaveLength(0);
  });

  it('tears down a scope binding inserted into an instance when the instance is removed', async () => {
    const state = reactive({ items: [{ id: 1 }], label: 'a' });
    const { $ } = await mount(
      `<ul data-rz-scope="s"><template data-rz-render="items" data-rz-key="id"><li></li></template></ul>`,
      { scopes: { s: () => state } },
    );
    const b = document.createElement('b');
    b.setAttribute('data-rz-text', 'label');
    $('li').append(b);
    await nextMicrotask();
    expect(b.textContent).toBe('a');

    state.items.length = 0;
    await nextMicrotask();
    state.label = 'b';
    expect(b.textContent).toBe('a');
  });

  it('tears down a global binding inserted into an instance when the instance is removed', async () => {
    const { app, $ } = await mount(
      `<ul><template data-rz-render="@list.items" data-rz-key="id"><li></li></template></ul>`,
      { stores: { list: { items: [{ id: 1 }], label: 'a' } } },
    );
    const b = document.createElement('b');
    b.setAttribute('data-rz-text', '@list.label');
    $('li').append(b);
    await nextMicrotask();
    expect(b.textContent).toBe('a');

    const list = app.stores.get('list')!;
    list.items.length = 0;
    await nextMicrotask();
    list.label = 'b';
    expect(b.textContent).toBe('a');
  });

  it('keeps a keyed instance’s DOM node when batch() moves its item', async () => {
    const items = reactive([{ id: 1 }, { id: 2 }, { id: 3 }]);
    const { root } = await mount(
      `<ul data-rz-scope="s"><template data-rz-render="items" data-rz-key="id"><li data-rz-text="~item.id"></li></template></ul>`,
      { scopes: { s: () => ({ items }) } },
    );
    const first = root.querySelector('li');
    batch(() => items.push(items.shift()!));
    expect(texts(root)).toEqual(['2', '3', '1']);
    expect(root.querySelectorAll('li')[2]).toBe(first);
  });

  it('keeps focus and a running transition in a moved keyed instance', async () => {
    const items = reactive([{ id: 1 }, { id: 2 }, { id: 3 }]);
    const { root } = await mount(
      `<ul data-rz-scope="s"><template data-rz-render="items" data-rz-key="id"><li><input /></li></template></ul>`,
      { scopes: { s: () => ({ items }) } },
    );
    const li = root.querySelectorAll('li')[2]!;
    const input = li.querySelector('input')!;
    input.focus();
    li.style.transition = 'opacity 10s';
    // Flush styles so the opacity change starts a transition
    getComputedStyle(li).getPropertyValue('opacity');
    li.style.opacity = '0';
    expect(li.getAnimations()).toHaveLength(1);

    batch(() => items.unshift(items.pop()!));
    expect(root.querySelector('li')).toBe(li);
    expect(document.activeElement).toBe(input);
    expect(li.getAnimations()).toHaveLength(1);
  });
  it.each([
    ['on the top element', '', ''],
    ['inside a wrapper', '<section>', '</section>'],
  ])('binds a scope %s of an instance, with the row’s ~item', async (_, open, close) => {
    const urls: string[] = [];
    worker.use(
      http.get('/api/search', ({ request }) => {
        urls.push(new URL(request.url).search);
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const hear = vi.fn();
    const pick = vi.fn();
    const { $, root } = await mount(
      `<template data-rz-render="@list.items">${open}
        <div data-rz-scope="row" data-rz-on="hello|root: hear">
          <b data-rz-text="q"></b><i data-rz-text="~item.name"></i>
          <button data-rz-on="click: ~item.pick"></button>
          <input name="v" data-rz-model="q" data-rz-fetch="change: /api/search" data-rz-send="q, ~item.id" data-rz-place="null">
        </div>${close}
      </template>`,
      {
        stores: { list: { items: [{ id: 1, name: 'a', pick }] } },
        scopes: { row: () => reactive({ q: 'old', hear }) },
      },
    );
    expect($('b').textContent).toBe('old');
    expect($('i').textContent).toBe('a');

    const input = $<HTMLInputElement>('input');
    input.value = 'new';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await expect.poll(() => urls).toEqual(['?v=new&q=new&id=1']);
    expect($('b').textContent).toBe('new');

    root.dispatchEvent(new CustomEvent('hello'));
    expect(hear.mock.calls[0]![0].render.index).toBe(0);

    $('button').click();
    expect(pick).toHaveBeenCalledOnce();
  });

  it('calls a scope method from an instance with this as the scope', async () => {
    class Counter {
      #count = 0;
      rows = 1;
      seen: number[] = [];
      add() {
        this.seen.push(++this.#count);
      }
    }
    const own = new Counter();
    const parent = new Counter();
    const { $ } = await mount(
      `<div data-rz-scope="parent">
        <template data-rz-render="rows">
          <div data-rz-scope="row"><b data-rz-on="click: add"></b></div>
          <i data-rz-on="click: add"></i>
        </template>
      </div>`,
      { scopes: { parent: () => parent, row: () => own } },
    );
    $('b').click();
    $('i').click();
    expect(own.seen).toEqual([1]);
    expect(parent.seen).toEqual([1]);
  });
  it('calls a scope method from a nested instance with this as the scope', async () => {
    class Picker {
      #count = 0;
      groups = [{ rows: [1] }];
      seen: number[] = [];
      pick() {
        this.seen.push(++this.#count);
      }
    }
    const picker = new Picker();
    const { $ } = await mount(
      `<div data-rz-scope="picker">
        <template data-rz-render="groups">
          <p><template data-rz-render="~item.rows"><b data-rz-on="click: pick"></b></template></p>
        </template>
      </div>`,
      { scopes: { picker: () => picker } },
    );
    $('b').click();
    expect(picker.seen).toEqual([1]);
  });

  it("sends the row's ~item with a request from the setup of a scope inside it", async () => {
    const urls: string[] = [];
    worker.use(
      http.get('/api/details', ({ request }) => {
        urls.push(new URL(request.url).search);
        return new HttpResponse(null, { status: 204 });
      }),
    );
    await mount(
      `<template data-rz-render="@list.items">
        <p data-rz-scope="row" data-rz-send="~item.id" data-rz-place="null"></p>
      </template>`,
      {
        stores: { list: { items: [{ id: 7 }] } },
        scopes: {
          row: ({ app, host }) => {
            void app.fetch('/api/details', { triggerEl: host });
            return {};
          },
        },
      },
    );
    await expect.poll(() => urls).toEqual(['?id=7']);
  });

  it('runs a scope setter from an instance with this as the scope', async () => {
    class Form {
      #name = 'a';
      rows = 1;
      get name() {
        return this.#name;
      }
      set name(value: string) {
        this.#name = value;
      }
    }
    const form = new Form();
    const { $ } = await mount(
      `<div data-rz-scope="form">
        <template data-rz-render="rows"><input data-rz-model="name"></template>
      </div>`,
      { scopes: { form: () => form } },
    );
    const input = $<HTMLInputElement>('input');
    expect(input.value).toBe('a');

    input.value = 'b';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    expect(form.name).toBe('b');
  });
});

describe('rz-render on <defs>', () => {
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const ds = (root: Element, selector: string) =>
    [...root.querySelectorAll(selector)].map((el) => el.getAttribute('d'));

  it('renders SVG instances after the <defs> and keeps keyed nodes across a reorder', async () => {
    const lines = reactive([
      { id: 1, d: 'M0 0L1 1' },
      { id: 2, d: 'M2 2L3 3' },
    ]);
    const { root } = await mount(
      `<svg data-rz-scope="s"><defs data-rz-render="lines" data-rz-key="id"><path class="line" data-rz-attr="d: ~item.d" /></defs></svg>`,
      { scopes: { s: () => ({ lines }) } },
    );
    const defs = root.querySelector('defs')!;
    const paths = [...root.querySelectorAll('path')];
    expect(defs.childElementCount).toBe(0);
    expect(paths.map((p) => p.namespaceURI)).toEqual([SVG_NS, SVG_NS]);
    // Siblings that follow the <defs>, so they paint
    expect(defs.nextElementSibling).toBe(paths[0]);
    expect(paths.every((p) => p.parentNode === defs.parentNode)).toBe(true);
    expect(ds(root, 'path')).toEqual(['M0 0L1 1', 'M2 2L3 3']);

    lines.reverse();
    expect(ds(root, 'path')).toEqual(['M2 2L3 3', 'M0 0L1 1']);
    expect(root.querySelectorAll('path')[0]).toBe(paths[1]);

    lines.push({ id: 3, d: 'M4 4L5 5' });
    expect(ds(root, 'path')).toHaveLength(3);
  });

  it('paints two <defs> over the same items in document order', async () => {
    const lines = reactive([{ id: 1 }, { id: 2 }]);
    const { root } = await mount(
      `<svg data-rz-scope="s">
        <defs data-rz-render="lines" data-rz-key="id"><path class="halo" /></defs>
        <defs data-rz-render="lines" data-rz-key="id"><path class="line" /></defs>
      </svg>`,
      { scopes: { s: () => ({ lines }) } },
    );
    const order = () =>
      [...root.querySelectorAll('path')].map((p) => p.getAttribute('class'));
    expect(order()).toEqual(['halo', 'halo', 'line', 'line']);
    lines.push({ id: 3 });
    expect(order()).toEqual(['halo', 'halo', 'halo', 'line', 'line', 'line']);
  });

  it('never binds the prototype outside an instance', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { root } = await mount(
      `<svg data-rz-scope="s"><defs data-rz-render="lines"><path data-rz-attr="d: ~item.d" /></defs></svg>`,
      { scopes: { s: () => ({ lines: [] }) } },
    );
    expect(root.querySelectorAll('path')).toHaveLength(0);
    expect(warn).not.toHaveBeenCalled();
  });

  it('renders a <defs> nested in another per instance', async () => {
    const groups = reactive([
      { id: 'a', dots: [{ cx: 1 }, { cx: 2 }] },
      { id: 'b', dots: [{ cx: 3 }] },
    ]);
    const { root } = await mount(
      `<svg data-rz-scope="s">
        <defs data-rz-render="groups" data-rz-key="id">
          <g data-rz-attr="data-id: ~item.id">
            <defs data-rz-render="~item.dots"><circle data-rz-attr="cx: ~item.cx" /></defs>
          </g>
        </defs>
      </svg>`,
      { scopes: { s: () => ({ groups }) } },
    );
    const cxs = (id: string) =>
      [...root.querySelectorAll(`g[data-id="${id}"] circle`)].map((c) =>
        c.getAttribute('cx'),
      );
    expect(cxs('a')).toEqual(['1', '2']);
    expect(cxs('b')).toEqual(['3']);

    groups[1]!.dots.push({ cx: 4 });
    expect(cxs('b')).toEqual(['3', '4']);
  });

  it('renders a <defs> added after start', async () => {
    const lines = reactive([{ d: 'M0 0' }]);
    const { root, $ } = await mount(`<svg data-rz-scope="s"></svg>`, {
      scopes: { s: () => ({ lines }) },
    });
    $('svg').innerHTML =
      `<defs data-rz-render="lines"><path data-rz-attr="d: ~item.d" /></defs>`;
    await expect.poll(() => ds(root, 'path')).toEqual(['M0 0']);
    expect(root.querySelector('defs')!.childElementCount).toBe(0);
  });

  it('warns when the prototype holds an id', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await mount(
      `<svg data-rz-scope="s"><defs data-rz-render="lines"><path id="line" /></defs></svg>`,
      { scopes: { s: () => ({ lines: [] }) } },
    );
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('rz-render: an id inside a rendered <defs>'),
      expect.anything(),
    );
  });

  it('warns once for an id in a nested prototype, not per instance', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await mount(
      `<svg data-rz-scope="s">
        <defs data-rz-render="groups"><g><defs data-rz-render="~item"><path id="dot" /></defs></g></defs>
      </svg>`,
      { scopes: { s: () => ({ groups: [[1], [2], [3]] }) } },
    );
    const idWarnings = warn.mock.calls.filter(([message]) =>
      String(message).includes('an id inside a rendered <defs>'),
    );
    expect(idWarnings).toHaveLength(1);
  });

  it('leaves a <defs> outside <svg> with its children', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { root } = await mount(
      `<div data-rz-scope="s"><defs data-rz-render="items"><span>kept</span></defs></div>`,
      { scopes: { s: () => ({ items: [1] }) } },
    );
    expect(root.querySelector('defs')!.textContent).toBe('kept');
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('rz-render: must be placed on a <template>'),
      expect.anything(),
    );
  });

  it('points a <template> inside <svg> to <defs>', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await mount(
      `<svg data-rz-scope="s"><template data-rz-render="items"></template></svg>`,
      {
        scopes: { s: () => ({ items: [] }) },
      },
    );
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('rz-render: a <template> inside <svg>'),
      expect.anything(),
    );
  });

  it('warns on any other SVG element', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await mount(`<svg data-rz-scope="s"><g data-rz-render="lines"></g></svg>`, {
      scopes: { s: () => ({ lines: [] }) },
    });
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('rz-render: must be placed on a <template>'),
      expect.anything(),
    );
  });
});
