import { describe, expect, it, vi } from 'vite-plus/test';
import { delay, HttpResponse, http, worker } from '../helpers/network';
import { mount } from '../helpers/mount';
import type { ErrorInterceptor } from '../../../src/types';

/**
 * Resends every failure except `CANCELED`, at most `max` times per request. `backoff`
 * runs before each resend and receives the request's cancel signal.
 */
function retry(
  max: number,
  backoff?: (signal: AbortSignal) => Promise<void>,
): ErrorInterceptor {
  const attempts = new WeakMap<object, number>();
  return async (error, config, { resend, signal }) => {
    const n = (attempts.get(config) ?? 0) + 1;
    if (error.code === 'CANCELED' || n > max) {
      return error;
    }
    attempts.set(config, n);
    await backoff?.(signal);
    return resend();
  };
}

/** A backoff that ends only when the request is canceled. `waiting` resolves once it starts. */
function untilCanceled() {
  const waiting = Promise.withResolvers<void>();
  const backoff = (signal: AbortSignal) =>
    new Promise<void>((resolve) => {
      waiting.resolve();
      signal.addEventListener('abort', () => resolve(), { once: true });
    });
  return { waiting: waiting.promise, backoff };
}

/** Serves `?q=old` a 503 and any other query its own value. Records each query sent. */
function serveSearch() {
  const sent: string[] = [];
  worker.use(
    http.get('/api/search', ({ request }) => {
      const q = new URL(request.url).searchParams.get('q')!;
      sent.push(q);
      return q === 'old'
        ? new HttpResponse(null, { status: 503 })
        : HttpResponse.json({ q });
    }),
  );
  return sent;
}

describe('error interceptor resend', () => {
  it('ends the request with the resent response, firing :success once and no :error', async () => {
    let served = 0;
    worker.use(
      http.get('/api/flaky', () =>
        ++served === 1
          ? new HttpResponse(null, { status: 503 })
          : HttpResponse.json({ v: 2 }),
      ),
    );
    const events: string[] = [];
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { app } = await mount('', {
      setup: (a) => {
        a.interceptor('error', retry(3));
        for (const phase of ['start', 'success', 'error', 'abort', 'end']) {
          a.on(`rz:fetch:${phase}`, () => events.push(phase));
        }
      },
    });

    const { data, error, status } = await app.fetch('/api/flaky');

    expect(served).toBe(2);
    expect(error).toBeNull();
    expect(status).toBe(200);
    expect(data).toEqual({ v: 2 });
    expect(events).toEqual(['start', 'success', 'end']);
    expect(warn).not.toHaveBeenCalled();
  });

  it('warns when an interceptor discards a successful resend', async () => {
    let served = 0;
    worker.use(
      http.get('/api/flaky', () =>
        ++served === 1
          ? new HttpResponse(null, { status: 503 })
          : HttpResponse.json({ v: 2 }),
      ),
    );
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { app } = await mount('', {
      setup: (a) =>
        a.interceptor('error', async (_error, _config, { resend }) => {
          await resend();
        }),
    });

    const { error } = await app.fetch('/api/flaky');

    expect(served).toBe(2);
    expect(error?.code).toBe(503);
    expect(warn).toHaveBeenCalledOnce();
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining("didn't return the successful response from 'resend()'"),
    );
  });

  it("doesn't warn when an interceptor falls back to the first error after a failed resend", async () => {
    let served = 0;
    worker.use(
      http.get(
        '/api/down',
        () => new HttpResponse(null, { status: ++served === 1 ? 503 : 500 }),
      ),
    );
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const retried = new WeakSet<object>();
    const { app } = await mount('', {
      setup: (a) =>
        a.interceptor('error', async (error, config, { resend }) => {
          if (retried.has(config)) {
            return error;
          }
          retried.add(config);
          const result = await resend();
          return result.error ? error : result;
        }),
    });

    const { error } = await app.fetch('/api/down');

    expect(served).toBe(2);
    expect(error?.code).toBe(503);
    expect(warn).not.toHaveBeenCalled();
  });

  it('runs the error chain on every failed attempt until the interceptor stops', async () => {
    let served = 0;
    worker.use(
      http.get('/api/down', () => {
        served++;
        return new HttpResponse(null, { status: 503 });
      }),
    );
    const seen = vi.fn();
    const errors = vi.fn();
    const { app } = await mount('', {
      setup: (a) => {
        a.interceptor('error', (error) => {
          seen(error.code);
          return error;
        });
        a.interceptor('error', retry(2));
        a.on('rz:fetch:error', (e) => errors(e.detail.error?.code));
      },
    });

    const { error } = await app.fetch('/api/down');

    expect(served).toBe(3);
    expect(seen).toHaveBeenCalledTimes(3);
    expect(error?.code).toBe(503);
    expect(errors).toHaveBeenCalledOnce();
    expect(errors).toHaveBeenCalledWith(503);
  });

  it('shows an interceptor registered after the retry only the final failure', async () => {
    worker.use(http.get('/api/down', () => new HttpResponse(null, { status: 503 })));
    const before = vi.fn();
    const after = vi.fn();
    const { app } = await mount('', {
      setup: (a) => {
        a.interceptor('error', (error) => {
          before(error.code);
          return error;
        });
        a.interceptor('error', retry(2));
        a.interceptor('error', (error) => {
          after(error.code);
          return error;
        });
      },
    });

    await app.fetch('/api/down');

    expect(before).toHaveBeenCalledTimes(3);
    expect(after).toHaveBeenCalledOnce();
  });

  it('cancels the retries when a newer request with the same abortKey starts', async () => {
    const sent = serveSearch();
    const { waiting, backoff } = untilCanceled();
    const events: string[] = [];
    const { app } = await mount('', {
      setup: (a) => {
        a.interceptor('error', retry(3, backoff));
        for (const phase of ['success', 'error', 'abort']) {
          a.on(`rz:fetch:${phase}`, (e) =>
            events.push(`${e.detail.config.params?.q} ${phase}`),
          );
        }
      },
    });

    const older = app.fetch('/api/search', { params: { q: 'old' }, abortKey: 'search' });
    await waiting;
    const newer = await app.fetch('/api/search', {
      params: { q: 'new' },
      abortKey: 'search',
    });

    expect((await older).error?.code).toBe('CANCELED');
    expect(newer.error).toBeNull();
    expect(newer.data).toEqual({ q: 'new' });
    // The canceled resend sent nothing
    expect(sent).toEqual(['old', 'new']);
    expect(events.sort()).toEqual(['new success', 'old abort']);
  });

  it('holds the abortKey through a backoff after a request interceptor throws', async () => {
    const sent = serveSearch();
    const { waiting, backoff } = untilCanceled();
    const { app } = await mount('', {
      setup: (a) => {
        a.interceptor('request', (config) => {
          if (config.params?.q === 'old') {
            throw new Error('no token');
          }
        });
        a.interceptor('error', retry(3, backoff));
      },
    });

    const older = app.fetch('/api/search', { params: { q: 'old' }, abortKey: 'search' });
    await waiting;
    const newer = await app.fetch('/api/search', {
      params: { q: 'new' },
      abortKey: 'search',
    });

    expect((await older).error?.code).toBe('CANCELED');
    expect(newer.data).toEqual({ q: 'new' });
    expect(sent).toEqual(['new']);
  });

  it('re-runs the request interceptors on a resend after a request interceptor throws', async () => {
    let auth: string | null = null;
    worker.use(
      http.get('/api/me', ({ request }) => {
        auth = request.headers.get('Authorization');
        return HttpResponse.json({ ok: true });
      }),
    );
    let calls = 0;
    const { app } = await mount('', {
      setup: (a) => {
        a.interceptor('request', (config) => {
          calls++;
          if (calls === 1) {
            throw new Error('token refresh failed');
          }
          config.headers.Authorization = `Bearer ${calls}`;
        });
        a.interceptor('error', retry(1));
      },
    });

    const { data, error } = await app.fetch('/api/me');

    expect(error).toBeNull();
    expect(data).toEqual({ ok: true });
    expect(calls).toBe(2);
    expect(auth).toBe('Bearer 2');
  });

  it('gives each attempt its own timeout, which never aborts the cancel signal', async () => {
    let served = 0;
    worker.use(
      http.get('/api/slow', async () => {
        if (++served === 1) {
          await delay(200);
        }
        return HttpResponse.json({ v: served });
      }),
    );
    const aborted = vi.fn();
    const { app } = await mount('', {
      setup: (a) => {
        a.interceptor('error', (error, _config, { signal }) => {
          aborted(signal.aborted);
          return error;
        });
        a.interceptor('error', retry(1));
      },
    });

    const { data, error } = await app.fetch('/api/slow', { timeout: 50 });

    expect(error).toBeNull();
    expect(data).toEqual({ v: 2 });
    expect(aborted).toHaveBeenCalledExactlyOnceWith(false);
  });
});
