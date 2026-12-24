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
});
