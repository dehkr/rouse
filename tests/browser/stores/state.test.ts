import { describe, expect, it } from 'vite-plus/test';
import { reactive } from '../../../src/reactivity/reactive';
import { mount } from '../helpers/mount';

class Model {
  v = 0;
}

const NON_PLAIN: [string, () => object][] = [
  ['an array', () => []],
  ['a class instance', () => new Model()],
  ['a Map', () => new Map()],
  ['a Date', () => new Date()],
];

describe('store state', () => {
  it.each(NON_PLAIN)('app.store() rejects %s', async (_, make) => {
    const { app } = await mount('');
    expect(() => app.store('s', make())).toThrow(/must be a plain object/);
    expect(app.stores.get('s')).toBeUndefined();
  });

  it.each(NON_PLAIN)('stores.update() rejects %s', async (_, make) => {
    const { app } = await mount('', { setup: (a) => a.store('s', { v: 1 }) });
    expect(() => app.stores.update('s', make())).toThrow(/must be a plain object/);
    expect(app.stores.get('s')).toEqual({ v: 1 });
  });

  it('accepts a null-prototype object', async () => {
    const state = Object.assign(Object.create(null), { v: 1 });
    const { app, $ } = await mount('<span data-rz-text="@s.v"></span>', {
      setup: (a) => a.store('s', state),
    });
    app.stores.update('s', Object.assign(Object.create(null), { v: 2 }));
    await expect.poll(() => $('span').textContent).toBe('2');
  });

  it('accepts an already reactive object', async () => {
    const { app, $ } = await mount('<span data-rz-text="@s.v"></span>', {
      setup: (a) => a.store('s', reactive({ v: 1 })),
    });
    app.stores.update('s', reactive({ v: 2 }));
    await expect.poll(() => $('span').textContent).toBe('2');
  });
});
