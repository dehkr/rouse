import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { invalidReason, preparePayload, resolveUrl } from '../../../src/net/payload';
import type { FetchRequest } from '../../../src/types';

beforeEach(() => {
  vi.stubGlobal('document', { baseURI: 'https://app.test/page/' });
  vi.stubGlobal('location', { origin: 'https://app.test' });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const prepare = (options: Partial<FetchRequest>, baseUrl = '') => {
  const { url, init } = preparePayload(
    { url: '/api', ...options } as FetchRequest,
    baseUrl,
  );
  return { url, ...init };
};

describe('resolveUrl', () => {
  it('returns an absolute URL unchanged', () => {
    expect(resolveUrl('https://other.test/x', 'https://base.test/').href).toBe(
      'https://other.test/x',
    );
  });

  it('resolves against the document base without a baseUrl', () => {
    expect(resolveUrl('items', '').href).toBe('https://app.test/page/items');
    expect(resolveUrl('/items', '').href).toBe('https://app.test/items');
  });

  it('treats baseUrl as a directory, with or without a trailing slash', () => {
    expect(resolveUrl('items', 'https://api.test/v1').href).toBe(
      'https://api.test/v1/items',
    );
    expect(resolveUrl('items', 'https://api.test/v1/').href).toBe(
      'https://api.test/v1/items',
    );
  });

  it('resolves a relative baseUrl against the document base', () => {
    expect(resolveUrl('items', '/api').href).toBe('https://app.test/api/items');
  });

  it.each(['blob:https://app.test/x', 'data:text/plain,hi'])(
    'rejects the unsupported scheme in %s',
    (url) => {
      expect(() => resolveUrl(url, '')).toThrow(TypeError);
    },
  );
});

describe('invalidReason', () => {
  const check = (options: Partial<FetchRequest>) =>
    invalidReason({ url: '/api', ...options } as FetchRequest, '');

  it.each(['GET', 'HEAD'] as const)('rejects a %s request with a body', (method) => {
    expect(check({ method, body: { a: 1 } })).not.toBeNull();
  });

  it('rejects a URL that does not resolve', () => {
    expect(check({ url: 'http://' })).not.toBeNull();
  });

  it('accepts a POST with a body and a GET without one', () => {
    expect(check({ method: 'POST', body: { a: 1 } })).toBeNull();
    expect(check({})).toBeNull();
  });
});

describe('preparePayload', () => {
  it('defaults to GET and sets the Rouse request headers', () => {
    const { method, headers, body } = prepare({});
    expect(method).toBe('GET');
    expect(headers.get('Rouse-Request')).toBe('true');
    expect(headers.get('Accept')).toContain('application/json');
    expect(body).toBeNull();
  });

  it('uppercases the method', () => {
    expect(prepare({ method: 'post' as FetchRequest['method'] }).method).toBe('POST');
  });

  it('replaces URL query values with params, repeating array values', () => {
    const { url: href } = prepare({
      url: '/api?page=1&keep=y',
      params: { page: 2, tag: ['a', 'b'], skip: null },
    });
    const url = new URL(href);
    expect(url.searchParams.getAll('page')).toEqual(['2']);
    expect(url.searchParams.getAll('tag')).toEqual(['a', 'b']);
    expect(url.searchParams.get('keep')).toBe('y');
    expect(url.searchParams.has('skip')).toBe(false);
  });

  describe('Rouse-Request', () => {
    it.each(['/api', 'https://app.test/api'])('is sent to the page origin: %s', (url) => {
      expect(prepare({ url }).headers.get('Rouse-Request')).toBe('true');
    });

    it('is left out for another origin', () => {
      const { headers } = prepare({ url: 'https://api.other.test/x' });
      expect(headers.has('Rouse-Request')).toBe(false);
    });

    it('is left out when a cross-origin baseUrl resolves the URL', () => {
      const { headers } = prepare({ url: 'x' }, 'https://api.other.test');
      expect(headers.has('Rouse-Request')).toBe(false);
    });

    it('is sent to another origin when headers declare it', () => {
      const { headers } = prepare({
        url: 'https://api.other.test/x',
        headers: { 'Rouse-Request': 'true' },
      });
      expect(headers.get('Rouse-Request')).toBe('true');
    });
  });

  it('removes a header set to null and sends falsy values literally', () => {
    // Untyped callers can pass non-string header values
    const declared = { 'Rouse-Request': null, 'X-Zero': 0, 'X-Empty': '' } as Record<
      string,
      any
    >;
    const { headers } = prepare({ headers: declared });
    expect(headers.has('Rouse-Request')).toBe(false);
    expect(headers.get('X-Zero')).toBe('0');
    expect(headers.get('X-Empty')).toBe('');
  });

  it('serializes an object body as JSON', () => {
    const { body, headers } = prepare({ method: 'POST', body: { a: 1 } });
    expect(body).toBe('{"a":1}');
    expect(headers.get('Content-Type')).toBe('application/json');
  });

  it('sends URLSearchParams as form-urlencoded', () => {
    const params = new URLSearchParams({ a: '1' });
    const { body, headers } = prepare({ method: 'POST', body: params });
    expect(body).toBe(params);
    expect(headers.get('Content-Type')).toBe('application/x-www-form-urlencoded');
  });

  it('passes strings, FormData, and binary bodies through without a Content-Type', () => {
    for (const sent of ['raw', new FormData(), new Blob(['x']), new Uint8Array([1])]) {
      const { body, headers } = prepare({ method: 'POST', body: sent });
      expect(body).toBe(sent);
      expect(headers.has('Content-Type')).toBe(false);
    }
  });

  it('sends a number body as text/plain', () => {
    const { body, headers } = prepare({ method: 'POST', body: 42 as any });
    expect(body).toBe('42');
    expect(headers.get('Content-Type')).toBe('text/plain');
  });

  it('keeps a declared Content-Type over the body default', () => {
    const { headers } = prepare({
      method: 'POST',
      body: { a: 1 },
      headers: { 'Content-Type': 'application/merge-patch+json' },
    });
    expect(headers.get('Content-Type')).toBe('application/merge-patch+json');
  });

  it('keeps RequestInit options and strips the Rouse-only ones', () => {
    const { init } = preparePayload(
      {
        url: '/api',
        method: 'POST',
        credentials: 'include',
        timeout: 5000,
        abortKey: 'k',
        indicator: null,
        skipInterceptors: true,
        submitter: null,
        signal: new AbortController().signal,
        params: { p: 1 },
      },
      '',
    );
    expect(Object.keys(init).sort()).toEqual([
      'body',
      'credentials',
      'headers',
      'method',
    ]);
  });
});
