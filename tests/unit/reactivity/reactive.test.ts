import { effect } from 'alien-signals';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { getRaw, reactive, untracked } from '../../../src/reactivity/reactive';
import { trackDirty } from '../../../src/reactivity/tracking';

const stops: Array<() => void> = [];

/** Runs `fn` in an effect and returns a spy counting its runs. Stopped after each test. */
function track(fn: () => unknown) {
  const runs = vi.fn();
  stops.push(
    effect(() => {
      runs();
      fn();
    }),
  );
  return runs;
}

afterEach(() => {
  stops.splice(0).forEach((stop) => stop());
});

describe('reactive', () => {
  it('returns one proxy per object, and a proxy unchanged', () => {
    const raw = { a: 1 };
    const proxy = reactive(raw);
    expect(proxy).not.toBe(raw);
    expect(reactive(raw)).toBe(proxy);
    expect(reactive(proxy)).toBe(proxy);
    expect(getRaw(proxy)).toBe(raw);
  });

  it('keeps writes through `__proto__` off `Object.prototype`', () => {
    const state: any = reactive({});
    state['__proto__'].polluted = true;
    const polluted = Object.hasOwn(Object.prototype, 'polluted');
    Reflect.deleteProperty(Object.prototype, 'polluted');
    expect(polluted).toBe(false);
  });

  it('returns built-ins unproxied', () => {
    for (const value of [new Map(), new Set(), new Date()]) {
      expect(reactive(value)).toBe(value);
    }
  });

  it('returns class instances unproxied', () => {
    class Counter {
      #n = 0;
      inc() {
        return ++this.#n;
      }
    }
    const state = reactive({ counter: new Counter() });
    expect(state.counter.inc()).toBe(1);
  });

  it('returns a nested class instance as the same raw instance', () => {
    class Thing {}
    const thing = new Thing();
    const state = reactive({ nested: { thing } });
    expect(state.nested.thing).toBe(thing);
    expect(reactive(thing)).toBe(thing);
  });

  it('proxies objects with a null prototype', () => {
    const raw = Object.create(null) as { a?: number };
    raw.a = 1;
    const proxy = reactive(raw);
    expect(proxy).not.toBe(raw);
    expect(getRaw(proxy)).toBe(raw);
    const runs = track(() => proxy.a);
    proxy.a = 2;
    expect(runs).toHaveBeenCalledTimes(2);
  });

  it('proxies nested objects lazily, on read', () => {
    const raw = { inner: { x: 1 } };
    const state = reactive(raw);
    expect(getRaw(state.inner)).toBe(raw.inner);
    expect(state.inner).not.toBe(raw.inner);
  });
});

describe('tracking', () => {
  it('re-runs an effect when a key it read changes', () => {
    const state = reactive({ a: 1, b: 1 });
    const runs = track(() => state.a);
    state.a = 2;
    state.b = 2;
    expect(runs).toHaveBeenCalledTimes(2);
  });

  it('ignores a write of the value a key already holds', () => {
    const state = reactive({ a: 1 });
    const runs = track(() => state.a);
    state.a = 1;
    expect(runs).toHaveBeenCalledOnce();
  });

  it('tracks nested reads', () => {
    const state = reactive({ user: { name: 'A' } });
    const runs = track(() => state.user.name);
    state.user.name = 'B';
    expect(runs).toHaveBeenCalledTimes(2);
  });

  it('stores the raw object when a proxy is assigned', () => {
    const inner = reactive({ x: 1 });
    const state = reactive<{ inner?: { x: number } }>({});
    state.inner = inner;
    expect(getRaw(state).inner).toBe(getRaw(inner));
  });

  it('re-runs key enumeration on an added or deleted key', () => {
    const state = reactive<Record<string, number>>({ a: 1 });
    const runs = track(() => Object.keys(state));
    state.b = 2;
    delete state.a;
    expect(runs).toHaveBeenCalledTimes(3);
  });

  it('re-runs an `in` check when the key is added later', () => {
    const state = reactive<Record<string, number>>({});
    let present = false;
    const runs = track(() => {
      present = 'late' in state;
    });
    state.late = 1;
    expect(runs).toHaveBeenCalledTimes(2);
    expect(present).toBe(true);
  });

  it('does not subscribe an effect to a key it writes', () => {
    const state = reactive({ a: 1, b: 0 });
    const runs = track(() => {
      state.b = state.a + 1;
    });
    state.b = 100;
    expect(runs).toHaveBeenCalledOnce();
    state.a = 5;
    expect(state.b).toBe(6);
  });
});

describe('accessors', () => {
  it('caches a getter as a computed with the proxy as `this`', () => {
    const getter = vi.fn(function (this: { a: number }) {
      return this.a * 2;
    });
    const state = reactive({
      a: 1,
      get double() {
        return getter.call(this);
      },
    });
    expect(state.double).toBe(2);
    expect(state.double).toBe(2);
    expect(getter).toHaveBeenCalledOnce();
    state.a = 5;
    expect(state.double).toBe(10);
  });

  it('re-runs an effect reading a getter when its dependency changes', () => {
    const state = reactive({
      a: 1,
      get double() {
        return this.a * 2;
      },
    });
    const runs = track(() => state.double);
    state.a = 2;
    expect(runs).toHaveBeenCalledTimes(2);
  });

  it('writes through a setter', () => {
    const state = reactive({
      _v: 1,
      get v() {
        return this._v;
      },
      set v(next: number) {
        this._v = next * 10;
      },
    });
    state.v = 2;
    expect(state._v).toBe(20);
  });

  describe('that throw', () => {
    const make = (ok: boolean) =>
      reactive({
        ok,
        get v() {
          if (!this.ok) {
            throw new Error('boom');
          }
          return 'fine';
        },
        get outer() {
          return `outer ${this.v}`;
        },
      });

    it.each(['v', 'outer'] as const)(
      'throw on every read of `%s` until it recovers',
      (key) => {
        const state = make(false);
        expect(() => state[key]).toThrow('boom');
        expect(() => state[key]).toThrow('boom');
        state.ok = true;
        expect(state[key]).toContain('fine');
        state.ok = false;
        expect(() => state[key]).toThrow('boom');
        expect(() => state[key]).toThrow('boom');
      },
    );

    it('re-run an effect created while they throw', () => {
      const state = make(false);
      const seen: string[] = [];
      expect(() => track(() => seen.push(state.v))).toThrow('boom');
      state.ok = true;
      expect(seen).toEqual(['fine']);
    });

    it('re-run an effect after they throw in a re-run', () => {
      const state = make(true);
      const seen: string[] = [];
      track(() => seen.push(state.v));
      expect(() => (state.ok = false)).toThrow('boom');
      state.ok = true;
      expect(seen).toEqual(['fine', 'fine']);
    });
  });
});

describe('arrays', () => {
  it('notifies once per mutator call', () => {
    const list = reactive([1, 2, 3]);
    const runs = track(() => list.length);
    list.push(4, 5);
    list.splice(0, 2);
    expect(runs).toHaveBeenCalledTimes(3);
  });

  it.each<[string, (list: number[]) => unknown]>([
    ['sort', (list) => list.sort((a, b) => a - b)],
    ['reverse', (list) => list.reverse()],
    ['fill', (list) => list.fill(0)],
    ['copyWithin', (list) => list.copyWithin(0, 1)],
  ])('returns the proxy from %s', (_, mutate) => {
    const list = reactive([2, 1]);
    expect(mutate(list)).toBe(list);
  });

  it('re-runs an effect on a write chained on a mutator', () => {
    const list = reactive([2, 1]);
    const runs = track(() => list.length);
    list.sort((a, b) => a - b).push(3);
    expect(runs).toHaveBeenCalledTimes(2);
  });

  it('re-runs an effect iterating the array on index writes', () => {
    const list = reactive([1, 2]);
    let sum = 0;
    const runs = track(() => {
      sum = 0;
      for (const n of list) {
        sum += n;
      }
    });
    list[0] = 10;
    expect(runs).toHaveBeenCalledTimes(2);
    expect(sum).toBe(12);
  });

  it('re-runs a length reader on an index write past the end', () => {
    const list = reactive([1, 2, 3]);
    let length = 0;
    const runs = track(() => (length = list.length));
    list[list.length] = 4;
    expect(runs).toHaveBeenCalledTimes(2);
    expect(length).toBe(4);
  });

  it('re-runs a length reader on an index write that leaves a hole', () => {
    const list = reactive<number[]>([1]);
    let length = 0;
    track(() => (length = list.length));
    list[10] = 1;
    expect(length).toBe(11);
  });

  it('does not re-run a length reader on an index write within bounds', () => {
    const list = reactive([1, 2, 3]);
    const runs = track(() => list.length);
    list[1] = 20;
    expect(runs).toHaveBeenCalledTimes(1);
  });

  it('runs an effect reading length and iterating once per index write past the end', () => {
    const list = reactive([1, 2]);
    const runs = track(() => list.length + list.map((n) => n).length);
    list[2] = 3;
    expect(runs).toHaveBeenCalledTimes(2);
  });

  it.each<[string, unknown[], (list: unknown[]) => void, string[]]>([
    ['an index write past the end', [1, 2], (list) => (list[2] = 3), ['0', '1', '2']],
    ['an index write that leaves a hole', [1], (list) => (list[3] = 4), ['0', '3']],
    // oxlint-disable-next-line no-sparse-arrays -- index 1 is a hole on purpose
    ['a write that fills a hole', [1, , 3], (list) => (list[1] = 2), ['0', '1', '2']],
    // oxlint-disable-next-line no-array-delete -- leaves a hole on purpose
    ['a delete', [1, 2], (list) => delete list[0], ['1']],
  ])('re-runs Object.keys() on %s', (_, initial, mutate, expected) => {
    const list = reactive(initial);
    let keys: string[] = [];
    track(() => (keys = Object.keys(list)));
    mutate(list);
    expect(keys).toEqual(expected);
  });

  it('passes reactive items to callbacks', () => {
    const list = reactive([{ done: false }]);
    const runs = track(() => list.map((item) => item.done));
    list.forEach((item) => {
      item.done = true;
    });
    expect(runs).toHaveBeenCalledTimes(2);
  });

  it.each<[string, (list: Array<{ n: number }>) => unknown]>([
    ['toSorted', (list) => list.toSorted((a, b) => a.n - b.n)],
    ['reduce', (list) => list.reduce((a, b) => (a.n > b.n ? a : b))],
    ['reduceRight', (list) => list.reduceRight((a, b) => (a.n > b.n ? a : b))],
  ])('re-runs an effect calling %s on an edit to any item', (_, read) => {
    for (const index of [0, 1, 2]) {
      const list = reactive([{ n: 1 }, { n: 5 }, { n: 3 }]);
      const runs = track(() => read(list));
      list[index]!.n += 10;
      expect(runs, `item ${index}`).toHaveBeenCalledTimes(2);
    }
  });

  it('passes the reduce initial value to the callback unproxied', () => {
    const initial = { total: 0 };
    const list = reactive([{ n: 1 }]);
    const seen: unknown[] = [];
    list.reduce((acc, item) => {
      seen.push(acc);
      acc.total += item.n;
      return acc;
    }, initial);
    expect(seen[0]).toBe(initial);
  });

  it('wraps the items of a new array a producer returns', () => {
    const list = reactive([{ x: 1 }]);
    const [first] = list.filter(() => true);
    expect(getRaw(first)).not.toBe(first);
  });

  it('finds an item whether searched by proxy or raw object', () => {
    const rawItem = { id: 1 };
    const list = reactive([rawItem]);
    const proxyItem = list[0] as typeof rawItem;
    expect(list.includes(proxyItem)).toBe(true);
    expect(list.includes(rawItem)).toBe(true);
    expect(list.indexOf(proxyItem)).toBe(0);
  });

  it('keeps a function passed to concat as data', () => {
    const fn = () => 1;
    const list = reactive<unknown[]>([]);
    expect(list.concat(fn)[0]).toBe(fn);
  });
});

describe('trackDirty', () => {
  it('reports the root key for top-level and nested writes', () => {
    const state = reactive({ a: 1, user: { name: 'A' } });
    const dirty = vi.fn();
    trackDirty(state, dirty);
    state.a = 2;
    state.user.name = 'B';
    expect(dirty.mock.calls).toEqual([['a'], ['user']]);
  });

  it('reports the root key for an array mutation and a delete', () => {
    const state = reactive<{ items: number[]; gone?: number }>({ items: [], gone: 1 });
    const dirty = vi.fn();
    trackDirty(state, dirty);
    state.items.push(1);
    delete state.gone;
    expect(dirty.mock.calls).toEqual([['items'], ['gone']]);
  });

  it('reports the root key for an index write past the end and an index delete', () => {
    const state = reactive({ items: [1] });
    const dirty = vi.fn();
    trackDirty(state, dirty);
    state.items[3] = 4;
    // oxlint-disable-next-line no-array-delete -- leaves a hole on purpose
    delete state.items[0];
    expect(dirty.mock.calls).toEqual([['items'], ['items']]);
  });

  it('reports nothing for a write of the same value', () => {
    const state = reactive({ a: 1 });
    const dirty = vi.fn();
    trackDirty(state, dirty);
    state.a = 1;
    expect(dirty).not.toHaveBeenCalled();
  });

  // `rz-render` reaches items through `map()`, without the get trap
  it('reports the root key for an edit inside an item from map()', () => {
    const state = reactive({ items: [{ name: 'a' }] });
    const dirty = vi.fn();
    trackDirty(state, dirty);
    const item = state.items.map((entry) => entry)[0] as { name: string };
    item.name = 'b';
    expect(dirty).toHaveBeenCalledWith('items');
  });

  it.each<[string, (items: Array<{ name: string }>, item: { name: string }) => unknown]>([
    ['push', (items, item) => items.push(item)],
    ['unshift', (items, item) => items.unshift(item)],
    ['splice', (items, item) => items.splice(0, 0, item)],
  ])('reports the root key for an edit inside an item inserted by %s', (_, insert) => {
    const state = reactive({ items: [] as Array<{ name: string }> });
    const dirty = vi.fn();
    trackDirty(state, dirty);
    insert(state.items, { name: 'a' });
    dirty.mockClear();
    const item = state.items.find((entry) => entry.name === 'a') as { name: string };
    item.name = 'b';
    expect(dirty).toHaveBeenCalledWith('items');
  });

  it('reports the root key for an edit inside an item of a nested array', () => {
    const state = reactive({ grid: [[{ on: false }]] });
    const dirty = vi.fn();
    trackDirty(state, dirty);
    for (const row of state.grid) {
      for (const cell of row) {
        cell.on = true;
      }
    }
    expect(dirty).toHaveBeenCalledWith('grid');
  });

  it('reports the new root key after an object moves to another key', () => {
    type Doc = { name: string } | null;
    const state = reactive<{ saved: Doc; draft: Doc }>({
      saved: { name: 'a' },
      draft: null,
    });
    const dirty = vi.fn();
    trackDirty(state, dirty);
    state.draft = state.saved;
    state.saved = null;
    dirty.mockClear();
    state.draft!.name = 'b';
    expect(dirty.mock.calls).toEqual([['draft']]);
  });

  it('reports the new root key for an edit deep inside a moved object', () => {
    type Doc = { inner: { on: boolean } } | null;
    const state = reactive<{ saved: Doc; draft: Doc }>({
      saved: { inner: { on: false } },
      draft: null,
    });
    const dirty = vi.fn();
    trackDirty(state, dirty);
    void state.saved!.inner.on;
    state.draft = state.saved;
    state.saved = null;
    dirty.mockClear();
    state.draft!.inner.on = true;
    expect(dirty.mock.calls).toEqual([['draft']]);
  });

  it('reports every root key that holds an edited object', () => {
    const state = reactive<{ saved: { name: string }; draft?: { name: string } }>({
      saved: { name: 'a' },
    });
    const dirty = vi.fn();
    trackDirty(state, dirty);
    state.draft = state.saved;
    dirty.mockClear();
    state.saved.name = 'b';
    expect(dirty.mock.calls).toEqual([['saved'], ['draft']]);
  });

  it('reports the array root key for an object pushed into an array', () => {
    const state = reactive({
      saved: { name: 'a' } as { name: string } | null,
      items: [] as Array<{ name: string }>,
    });
    const dirty = vi.fn();
    trackDirty(state, dirty);
    state.items.push(state.saved!);
    state.saved = null;
    dirty.mockClear();
    state.items[0]!.name = 'b';
    expect(dirty.mock.calls).toEqual([['items']]);
  });

  it('reports the new root key for an item a mutator moves out of an array', () => {
    const state = reactive({
      items: [{ name: 'a' }],
      picked: null as { name: string } | null,
    });
    const dirty = vi.fn();
    trackDirty(state, dirty);
    state.picked = state.items.splice(0, 1)[0]!;
    dirty.mockClear();
    state.picked.name = 'b';
    expect(dirty.mock.calls).toEqual([['picked']]);
  });

  it('reports the root key for an item added to an array while it was out of the store', () => {
    const state = reactive({ a: [{ n: 0 }, { n: 1 }], b: [] as Array<{ n: number }> });
    const dirty = vi.fn();
    trackDirty(state, dirty);
    const items = state.a;
    // Two checks cache the array's items
    items[0]!.n++;
    items[1]!.n++;
    state.a = [];
    // Drops the array's link to the root, so the array is untracked
    items[0]!.n++;
    items.push({ n: 2 });
    state.b = items;
    dirty.mockClear();
    items[2]!.n++;
    expect(dirty.mock.calls).toEqual([['b']]);
  });

  it('reports nothing for an edit inside an object removed from the store', () => {
    const state = reactive<{ saved: { name: string } | null }>({ saved: { name: 'a' } });
    const dirty = vi.fn();
    trackDirty(state, dirty);
    const detached = state.saved!;
    state.saved = null;
    dirty.mockClear();
    detached.name = 'b';
    expect(dirty).not.toHaveBeenCalled();
  });

  it('reports to every store that holds an edited object', () => {
    const shared = { name: 'a' };
    const first = reactive({ x: shared });
    const second = reactive({ y: shared });
    const firstDirty = vi.fn();
    const secondDirty = vi.fn();
    trackDirty(first, firstDirty);
    trackDirty(second, secondDirty);
    void first.x;
    second.y.name = 'b';
    expect(firstDirty.mock.calls).toEqual([['x']]);
    expect(secondDirty.mock.calls).toEqual([['y']]);
  });

  it('reports the root key for an edit inside an object that contains itself', () => {
    const state = reactive({ node: { name: 'a' } as { name: string; self?: unknown } });
    const dirty = vi.fn();
    trackDirty(state, dirty);
    state.node.self = state.node;
    dirty.mockClear();
    state.node.name = 'b';
    expect(dirty.mock.calls).toEqual([['node']]);
  });

  it('reports nothing for an edit inside an object a map() callback creates', () => {
    const state = reactive({ items: [{ name: 'a' }] });
    const dirty = vi.fn();
    trackDirty(state, dirty);
    const copy = state.items.map((entry) => ({ name: entry.name }))[0] as {
      name: string;
    };
    copy.name = 'b';
    expect(dirty).not.toHaveBeenCalled();
  });
});

describe('untracked', () => {
  it('reads without subscribing the surrounding effect', () => {
    const state = reactive({ a: 1, b: 1 });
    const runs = track(() => {
      void state.a;
      untracked(() => state.b);
    });
    state.b = 2;
    expect(runs).toHaveBeenCalledOnce();
    state.a = 2;
    expect(runs).toHaveBeenCalledTimes(2);
  });

  it('returns the callback result', () => {
    expect(untracked(() => 42)).toBe(42);
  });
});

describe('values it cannot proxy', () => {
  class Tile {
    letter = 'a';
  }

  it('stays quiet when state holds one, read directly or through array methods', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const state = reactive({
      tile: new Tile(),
      list: [new Tile()],
      get first() {
        return this.list[0];
      },
    });
    void state.tile;
    void state.first;
    void state.list[0];
    state.list.forEach(() => {});
    state.list.find(() => true);
    state.list.map((item) => item);
    void [...state.list];
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });
});
