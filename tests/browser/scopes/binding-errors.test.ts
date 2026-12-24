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
});
