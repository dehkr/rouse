import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import type { ScopeCtx } from '../../../src/types';
import { mount } from '../helpers/mount';

const makeFailing = () => ({
  get boom() {
    throw new Error('boom');
  },
});

describe('a binding that throws', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('is torn down with its scope, along with the bindings around it', async () => {
    let term!: AbortSignal;
    const onClick = vi.fn();
    const connect = vi.fn();
    const disconnect = vi.fn();
    const { $ } = await mount(
      `<div data-rz-scope="s">
        <i data-rz-on="click|window: onClick"></i>
        <b data-rz-on="click|window: onClick" data-rz-text="failing.boom"></b>
      </div>`,
      {
        scopes: {
          s: (ctx: ScopeCtx) => {
            term = ctx.term;
            return { failing: makeFailing(), onClick, connect, disconnect };
          },
        },
      },
    );
    window.dispatchEvent(new Event('click'));
    expect(onClick).toHaveBeenCalledTimes(2);
    expect(connect).toHaveBeenCalledOnce();

    $('[data-rz-scope]').remove();
    await expect.poll(() => term.aborted).toBe(true);
    window.dispatchEvent(new Event('click'));

    expect(onClick).toHaveBeenCalledTimes(2);
    expect(disconnect).toHaveBeenCalledOnce();
  });

  it.each([
    [
      'in a scope',
      `<div data-rz-scope="s"><b data-rz-text="failing.boom"></b><i data-rz-text="n"></i></div>`,
    ],
    [
      'outside any scope',
      `<b data-rz-text="@list.failing.boom"></b><i data-rz-text="@list.n"></i>`,
    ],
    [
      'in an rz-render instance',
      `<template data-rz-render="@list.rows">
        <b data-rz-text="@list.failing.boom"></b><i data-rz-text="~item"></i>
      </template>`,
    ],
  ])('is logged once and leaves the rest bound %s', async (_, html) => {
    const failing = makeFailing();
    const { $ } = await mount(html, {
      scopes: { s: () => ({ failing, n: 1 }) },
      stores: { list: { failing, n: 1, rows: [1] } },
    });

    expect($('i').textContent).toBe('1');
    expect(console.error).toHaveBeenCalledOnce();
    expect(console.error).toHaveBeenCalledWith(
      expect.stringContaining('rz-text'),
      $('b'),
      expect.objectContaining({ message: 'boom' }),
    );
  });

  it.each<[string, string, string?]>([
    ['in a scope', `<div id="w" data-rz-scope="s"><b data-rz-text="@list.v"></b></div>`],
    [
      'added to a mounted scope',
      `<div data-rz-scope="s"><div id="w"></div></div>`,
      `<b data-rz-text="@list.v"></b>`,
    ],
    ['outside any scope', `<div id="w"><b data-rz-text="@list.v"></b></div>`],
    [
      'in an rz-render instance',
      `<div id="w"><template data-rz-render="@list.rows"><b data-rz-text="@list.v"></b></template></div>`,
    ],
  ])(
    'updates once its getter recovers, until it is removed, %s',
    async (_, html, added) => {
      const getter = vi.fn((ok: boolean) => {
        if (!ok) {
          throw new Error('boom');
        }
        return 'fine';
      });
      const list = {
        ok: false,
        rows: [1],
        get v() {
          return getter(this.ok);
        },
      };
      const { app, $ } = await mount(html, {
        scopes: { s: () => ({}) },
        stores: { list },
      });
      if (added) {
        $('#w').innerHTML = added;
      }
      await expect.poll(() => getter.mock.calls.length).toBe(1);
      const store = app.stores.get('list') as typeof list;

      store.ok = true;
      expect($('b').textContent).toBe('fine');

      $('#w').remove();
      // Teardown runs in a MutationObserver callback
      await new Promise((resolve) => setTimeout(resolve));
      getter.mockClear();
      store.ok = false;
      expect(getter).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['rz-text', `<i data-rz-text="@list.bad"></i>`],
    ['rz-model', `<input data-rz-model="@list.bad">`],
    ['rz-render', `<template data-rz-render="@list.bad"><i></i></template>`],
    ['rz-prop', `<progress data-rz-prop="value: @list.rejected"></progress>`],
  ])('keeps later bindings current when %s fails on an update', async (slug, html) => {
    const list = {
      n: 0,
      get bad() {
        if (this.n === 1) {
          throw new Error('boom');
        }
        return [this.n];
      },
      // `<progress>` throws on a value that isn't a number
      get rejected() {
        return this.n === 1 ? 'abc' : this.n;
      },
      get double() {
        return this.n * 2;
      },
    };
    const { app, $ } = await mount(`${html}<b data-rz-text="@list.double"></b>`, {
      stores: { list },
    });
    const store = app.stores.get('list') as typeof list;

    store.n = 1;
    expect($('b').textContent).toBe('2');
    expect(console.error).toHaveBeenCalledOnce();
    expect(vi.mocked(console.error).mock.calls[0]![0]).toContain(slug);

    store.n = 2;
    expect($('b').textContent).toBe('4');
  });

  it('clears the element while its getter fails', async () => {
    const list = {
      ok: true,
      get v() {
        if (!this.ok) {
          throw new Error('boom');
        }
        return 'fine';
      },
    };
    const { app, $ } = await mount(`<b data-rz-text="@list.v"></b>`, {
      stores: { list },
    });
    const store = app.stores.get('list') as typeof list;

    store.ok = false;
    expect($('b').textContent).toBe('');
    store.ok = true;
    expect($('b').textContent).toBe('fine');
  });

  it('leaves the value of an rz-model input alone while its getter fails', async () => {
    const list = {
      ok: true,
      get v() {
        if (!this.ok) {
          throw new Error('boom');
        }
        return 'fine';
      },
    };
    const { app, $ } = await mount(`<input data-rz-model="@list.v">`, {
      stores: { list },
    });

    (app.stores.get('list') as typeof list).ok = false;
    expect(console.error).toHaveBeenCalledOnce();
    expect(($('input') as HTMLInputElement).value).toBe('fine');
  });

  it('still writes state from rz-model when the getter fails at bind', async () => {
    const list = {
      ok: false,
      text: 'a',
      get v() {
        if (!this.ok) {
          throw new Error('boom');
        }
        return this.text;
      },
      set v(next: string) {
        this.text = next;
      },
    };
    const { app, $ } = await mount(`<input data-rz-model="@list.v">`, {
      stores: { list },
    });
    const store = app.stores.get('list') as typeof list;
    store.ok = true;

    const input = $('input') as HTMLInputElement;
    expect(input.value).toBe('a');
    input.value = 'b';
    input.dispatchEvent(new Event('input'));
    expect(store.text).toBe('b');
  });

  it("doesn't stop later directives from binding when rz-on can't read its handler", async () => {
    const list = {
      n: 1,
      get bad(): { go(): void } {
        throw new Error('boom');
      },
    };
    const { $ } = await mount(
      `<button data-rz-on="click: @list.bad.go"></button><i data-rz-text="@list.n"></i>`,
      { stores: { list } },
    );

    expect($('i').textContent).toBe('1');
    expect(console.error).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining('rz-on'),
      $('button'),
      new Error('boom'),
    );
  });

  it('is stopped with its element when an rz-key getter throws on the first render', async () => {
    const reportError = vi.spyOn(window, 'reportError').mockImplementation(() => {});
    const readKey = vi.fn(() => {
      throw new Error('boom');
    });
    const makeRow = () => ({
      get id() {
        return readKey();
      },
    });
    const { app, $ } = await mount(
      `<div id="w"><template data-rz-render="@list.rows" data-rz-key="id"><i></i></template></div>`,
      { stores: { list: { rows: [makeRow()] } } },
    );
    expect(reportError).toHaveBeenCalledExactlyOnceWith(new Error('boom'));

    $('#w').remove();
    // Teardown runs in a MutationObserver callback
    await new Promise((resolve) => setTimeout(resolve));
    readKey.mockClear();
    (app.stores.get('list') as { rows: unknown[] }).rows = [makeRow()];
    expect(readKey).not.toHaveBeenCalled();
  });

  it('keeps later bindings current when an rz-key getter throws on an update', async () => {
    const reportError = vi.spyOn(window, 'reportError').mockImplementation(() => {});
    const list = {
      rows: [{ id: 1 }],
      get double() {
        return this.rows.length * 2;
      },
    };
    const { app, $ } = await mount(
      `<template data-rz-render="@list.rows" data-rz-key="id"><i data-rz-text="~item.id"></i></template>
      <b data-rz-text="@list.double"></b>`,
      { stores: { list } },
    );
    const store = app.stores.get('list') as typeof list;
    const failingRow = {
      get id(): number {
        throw new Error('boom');
      },
    };

    store.rows = [failingRow, { id: 2 }];
    expect(reportError).toHaveBeenCalledExactlyOnceWith(new Error('boom'));
    expect($('b').textContent).toBe('4');

    store.rows = [{ id: 3 }];
    expect($('i').textContent).toBe('3');
    expect($('b').textContent).toBe('2');
  });
});
