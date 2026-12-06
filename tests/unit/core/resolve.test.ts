import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import {
  parseDataSourcePath,
  parseStoreName,
  parseStoreRef,
} from '../../../src/core/resolve';

afterEach(() => {
  vi.restoreAllMocks();
});

const silenceWarn = () => vi.spyOn(console, 'warn').mockImplementation(() => {});

describe('parseDataSourcePath', () => {
  it('splits the source from a nested path', () => {
    expect(parseDataSourcePath('@cart.items.total')).toEqual({
      source: 'cart',
      namespace: null,
      nestedPath: 'items.total',
    });
  });

  it('reads a bare source', () => {
    expect(parseDataSourcePath('@cart')).toEqual({
      source: 'cart',
      namespace: null,
      nestedPath: '',
    });
  });

  it('splits a :: namespace and its nested path', () => {
    expect(parseDataSourcePath('@cart::status.syncing')).toEqual({
      source: 'cart',
      namespace: 'status',
      nestedPath: 'syncing',
    });
    expect(parseDataSourcePath('~item::index')).toEqual({
      source: 'item',
      namespace: 'index',
      nestedPath: '',
    });
  });
});

describe('parseStoreRef', () => {
  it('returns the source and nested path of a data reference', () => {
    expect(parseStoreRef('@cart.items')).toEqual({ source: 'cart', nestedPath: 'items' });
  });

  it('warns and returns null for a namespace reference', () => {
    const warn = silenceWarn();
    expect(parseStoreRef('@cart::status', 'push')).toBeNull();
    expect(warn.mock.calls[0]?.[0]).toContain('rz-push:');
  });
});

describe('parseStoreName', () => {
  const el = {} as Element;

  it('returns the name of a whole-store reference', () => {
    expect(parseStoreName('@cart', 'deposit', el)).toBe('cart');
  });

  it.each(['cart', '@', '@cart.items', '@cart::status'])(
    "warns once and returns null for '%s'",
    (ref) => {
      const warn = silenceWarn();
      expect(parseStoreName(ref, 'push', el)).toBeNull();
      expect(warn).toHaveBeenCalledOnce();
      expect(warn.mock.calls[0]?.[0]).toContain('rz-push:');
    },
  );

  it('leads its warnings with the label it is given', () => {
    const warn = silenceWarn();
    expect(parseStoreName('@cart.items', 'deposit', el, 'Rouse-Deposit')).toBeNull();
    expect(warn.mock.calls[0]?.[0]).toContain('Rouse-Deposit:');
  });
});
