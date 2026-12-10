import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { deepEqual } from '../../../src/plugins/sync/equal';
import { isPlainObject } from '../../../src/core/serializable';
import { clone, hasAccessor, patchState } from '../../../src/core/state';
import { reactive } from '../../../src/reactivity/reactive';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('clone', () => {
  it('copies nested data without sharing references', () => {
    const src = { a: { b: [1, { c: 2 }] } };
    const copy = clone(src);
    expect(copy).toEqual(src);
    expect(copy.a).not.toBe(src.a);
    expect(copy.a.b[1]).not.toBe(src.a.b[1]);
  });

  it('drops a `__proto__` key without changing the prototype of the copy', () => {
    const src = JSON.parse('{"user":{"__proto__":{"polluted":true},"name":"A"}}');
    const copy: any = clone(src);
    expect(isPlainObject(copy.user)).toBe(true);
    expect(copy.user.polluted).toBeUndefined();
    expect(copy).toEqual({ user: { name: 'A' } });
    expect(deepEqual(src, copy)).toBe(true);
  });

  it('drops functions, undefined, and accessors from objects', () => {
    const src = {
      keep: 1,
      fn() {},
      gone: undefined,
      get derived() {
        return 2;
      },
    };
    expect(clone(src)).toEqual({ keep: 1 });
  });

  it('turns functions, undefined, and holes in arrays into null, as JSON does', () => {
    // oxlint-disable-next-line no-sparse-arrays -- index 3 is a hole on purpose
    const src = [1, () => {}, undefined, , 5];
    expect(clone(src)).toEqual([1, null, null, null, 5]);
  });

  it('preserves cycles', () => {
    const src: Record<string, any> = { a: 1 };
    src.self = src;
    const copy = clone(src);
    expect(copy.self).toBe(copy);
  });

  it('honors toJSON(), so a Date clones to its ISO string', () => {
    expect(clone({ when: new Date(0) })).toEqual({ when: '1970-01-01T00:00:00.000Z' });
  });

  it('warns and returns {} for a non-plain object without toJSON()', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(clone({ tags: new Map() })).toEqual({ tags: {} });
    expect(warn).toHaveBeenCalledOnce();
    expect(warn.mock.calls[0]?.[0]).toContain('root.tags');
  });

  it('returns primitives as-is', () => {
    expect(clone(3)).toBe(3);
    expect(clone(null)).toBeNull();
    expect(clone('s')).toBe('s');
  });
});

describe('deepEqual', () => {
  it('compares nested data structurally', () => {
    expect(deepEqual({ a: [1, { b: 2 }] }, { a: [1, { b: 2 }] })).toBe(true);
    expect(deepEqual({ a: [1, { b: 2 }] }, { a: [1, { b: 3 }] })).toBe(false);
  });

  it('treats NaN as equal to NaN', () => {
    expect(deepEqual(NaN, NaN)).toBe(true);
  });

  it('treats an undefined key as absent', () => {
    expect(deepEqual({ a: 1, b: undefined }, { a: 1 })).toBe(true);
  });

  it('detects an extra key on either side', () => {
    expect(deepEqual({ a: 1 }, { a: 1, b: 2 })).toBe(false);
    expect(deepEqual({ a: 1, b: 2 }, { a: 1 })).toBe(false);
  });

  it('distinguishes an array from an object with the same keys', () => {
    expect(deepEqual([1], { 0: 1 })).toBe(false);
  });

  it('considers a value equal to its own clone', () => {
    const src = {
      a: 1,
      fn() {},
      get derived() {
        return 2;
      },
      list: [undefined, () => {}],
    };
    expect(deepEqual(src, clone(src))).toBe(true);
  });

  it('considers a Date, a Map, and a null-prototype object equal to their clones', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const bare = Object.assign(Object.create(null), { a: 1 });
    const src = { when: new Date(0), tags: new Map([['a', 1]]), bare };
    expect(deepEqual(src, clone(src))).toBe(true);
  });

  it('compares Dates by their ISO strings', () => {
    expect(deepEqual(new Date(0), new Date(0))).toBe(true);
    expect(deepEqual(new Date(0), new Date(1))).toBe(false);
  });

  it('terminates on cycles', () => {
    const a: Record<string, any> = { x: 1 };
    a.self = a;
    const b: Record<string, any> = { x: 1 };
    b.self = b;
    expect(deepEqual(a, b)).toBe(true);
  });
});

describe('patchState', () => {
  describe('replace', () => {
    it('writes source keys and deletes keys the source lacks', () => {
      const target: Record<string, any> = { a: 1, stale: true };
      patchState(target, { a: 2, b: 3 });
      expect(target).toEqual({ a: 2, b: 3 });
    });

    it('keeps accessors on the target untouched', () => {
      const target: Record<string, any> = {
        a: 1,
        get total() {
          return this.a * 2;
        },
      };
      patchState(target, { a: 5, total: 99 });
      expect(target.total).toBe(10);
    });
  });

  describe('merge (RFC 7396)', () => {
    it('leaves absent keys alone and deletes keys set to null', () => {
      const target: Record<string, any> = { a: 1, b: 2, c: 3 };
      patchState(target, { a: 10, b: null }, 'merge');
      expect(target).toEqual({ a: 10, c: 3 });
    });

    it('merges nested objects instead of replacing them', () => {
      const target: Record<string, any> = { user: { name: 'A', age: 1 } };
      patchState(target, { user: { age: 2 } }, 'merge');
      expect(target).toEqual({ user: { name: 'A', age: 2 } });
    });

    it('seeds an object over a non-object target and drops its nested nulls', () => {
      const target: Record<string, any> = { user: 'none' };
      patchState(target, { user: { name: 'A', gone: null } }, 'merge');
      expect(target).toEqual({ user: { name: 'A' } });
    });

    it('replaces arrays wholesale', () => {
      const target: Record<string, any> = { list: [1, 2, 3] };
      patchState(target, { list: [9] }, 'merge');
      expect(target).toEqual({ list: [9] });
    });

    it('skips undefined source values', () => {
      const target: Record<string, any> = { a: 1 };
      patchState(target, { a: undefined }, 'merge');
      expect(target).toEqual({ a: 1 });
    });

    it('skips keys that are accessors on the shape it mirrors', () => {
      const shape = {
        a: 1,
        get total() {
          return 0;
        },
      };
      const baseline: Record<string, any> = { a: 1 };
      patchState(baseline, { a: 2, total: 99 }, 'merge', shape);
      expect(baseline).toEqual({ a: 2 });
    });
  });

  describe.each(['replace', 'merge'] as const)('prototype pollution (%s)', (action) => {
    // `JSON.parse` makes `__proto__` an own key, unlike an object literal
    const payload = () => JSON.parse('{"__proto__":{"polluted":true},"a":2}');

    afterEach(() => {
      Reflect.deleteProperty(Object.prototype, 'polluted');
    });

    it.each([
      ['plain', (raw: object) => raw],
      ['reactive', (raw: object) => reactive(raw)],
    ])('ignores a `__proto__` key on a %s target', (_, wrap) => {
      const raw: Record<string, any> = { a: 1 };
      patchState(wrap(raw), payload(), action);
      expect(Object.hasOwn(Object.prototype, 'polluted')).toBe(false);
      expect(Object.getPrototypeOf(raw)).toBe(Object.prototype);
      expect(Object.keys(raw)).toEqual(['a']);
      expect(raw.a).toBe(2);
    });

    it('keeps `constructor` and `prototype` as data without touching built-ins', () => {
      const target: Record<string, any> = {};
      const source = {
        constructor: { prototype: { polluted: true } },
        prototype: 'data',
      };
      patchState(target, source, action);
      expect(Object.hasOwn(Object.prototype, 'polluted')).toBe(false);
      expect(target).toEqual(source);
    });
  });

  it('ignores a nested `__proto__` key when merging', () => {
    const target: Record<string, any> = { user: { name: 'A' } };
    patchState(target, JSON.parse('{"user":{"__proto__":{"polluted":true}}}'), 'merge');
    const polluted = Object.hasOwn(Object.prototype, 'polluted');
    Reflect.deleteProperty(Object.prototype, 'polluted');
    expect(polluted).toBe(false);
    expect(target).toEqual({ user: { name: 'A' } });
  });
});

describe('hasAccessor', () => {
  it('is true for getters and methods, false for data and missing keys', () => {
    const obj = {
      data: 1,
      method() {},
      get g() {
        return 1;
      },
    };
    expect(hasAccessor(obj, 'g')).toBe(true);
    expect(hasAccessor(obj, 'method')).toBe(true);
    expect(hasAccessor(obj, 'data')).toBe(false);
    expect(hasAccessor(obj, 'missing')).toBe(false);
  });
});

describe('isPlainObject', () => {
  it('accepts object literals and null-prototype objects', () => {
    expect(isPlainObject({})).toBe(true);
    expect(isPlainObject(Object.create(null))).toBe(true);
  });

  it('rejects arrays, null, class instances, and built-ins', () => {
    class Thing {}
    expect(isPlainObject([])).toBe(false);
    expect(isPlainObject(null)).toBe(false);
    expect(isPlainObject(new Thing())).toBe(false);
    expect(isPlainObject(new Date())).toBe(false);
    expect(isPlainObject(new Map())).toBe(false);
  });
});
