import { describe, expect, it, vi } from 'vite-plus/test';
import { delay, HttpResponse, http, worker } from '../helpers/network';
import { mount } from '../helpers/mount';
import { sync } from '../../../src/plugins/sync';
import type { ErrorInterceptor } from '../../../src/types';

describe('interceptors', () => {
  it('lets an async request interceptor add a header', async () => {
    let auth: string | null = null;
    worker.use(
      http.get('/api/me', ({ request }) => {
        auth = request.headers.get('Authorization');
        return HttpResponse.json({});
      }),
    );
    const { app } = await mount('', {
      setup: (a) =>
        a.interceptor('request', async (config) => {
          await delay(5);
          config.headers = { ...config.headers, Authorization: 'Bearer t' };
        }),
    });
    await app.fetch('/api/me');
    expect(auth).toBe('Bearer t');
  });

  it('chains in registration order, each receiving the previous result', async () => {
    worker.use(http.get('/api/n', () => HttpResponse.json({ v: 1 })));
    const { app } = await mount('', {
      setup: (a) => {
        a.interceptor('response', (data) => ({ v: data.v + 1 }));
        a.interceptor('response', (data) => ({ v: data.v * 10 }));
      },
    });
    const { data } = await app.fetch('/api/n');
    expect(data).toEqual({ v: 20 });
  });

  it('unwraps an envelope before rz-deposit routes it', async () => {
    worker.use(
      http.get('/api/user', () => HttpResponse.json({ result: { name: 'Grace' } })),
    );
    const { app, $ } = await mount(
      `<button data-rz-fetch="click: /api/user" data-rz-deposit="@user">Load</button>`,
      {
        stores: { user: { name: 'Ada' } },
        setup: (a) => a.interceptor('response', (data) => data?.result ?? data),
      },
    );
    $('button').click();
    await expect.poll(() => app.stores.get('user')?.name).toBe('Grace');
    expect(app.stores.get('user')).not.toHaveProperty('result');
  });

  it('rewrites an error before any error event sees it', async () => {
    worker.use(http.get('/api/fail', () => new HttpResponse(null, { status: 503 })));
    const seen = vi.fn();
    const { app } = await mount('', {
      setup: (a) => {
        a.interceptor('error', (error) => ({ ...error, message: 'Try again later.' }));
        a.on('rz:fetch:error', (e) => seen(e.detail.error?.message));
      },
    });
    const { error } = await app.fetch('/api/fail');
    expect(error?.code).toBe(503);
    expect(error?.message).toBe('Try again later.');
    expect(seen).toHaveBeenCalledWith('Try again later.');
  });

  it('keeps the error when an error interceptor returns nothing', async () => {
    worker.use(
      http.get('/api/fail', () =>
        HttpResponse.html('<p>Server error</p>', { status: 500 }),
      ),
    );
    const seen = vi.fn();
    const events: string[] = [];
    const { $ } = await mount(
      `<button data-rz-fetch="click: /api/fail" data-rz-place="innerHTML: #out">Load</button>
      <div id="out">Before</div>`,
      {
        setup: (a) => {
          a.interceptor('error', (error) => {
            error.message = 'Logged';
          });
          a.interceptor('error', (error) => {
            seen(error);
            return error;
          });
          for (const phase of ['success', 'error']) {
            a.on(`rz:fetch:${phase}`, () => events.push(phase));
          }
        },
      },
    );

    $('button').click();
    await expect.poll(() => events).toEqual(['error']);

    expect(seen).toHaveBeenCalledWith(
      expect.objectContaining({ code: 500, message: 'Logged' }),
    );
    expect($('#out').textContent).toBe('Before');
  });

  // The type allows only an error, a response, or nothing; plain JavaScript returns anything
  it.each([null, false, 0, '', 1, 'logged'])(
    'keeps the error when an error interceptor returns %o',
    async (value) => {
      worker.use(http.get('/api/fail', () => new HttpResponse(null, { status: 503 })));
      const events: string[] = [];
      const { app } = await mount('', {
        setup: (a) => {
          a.interceptor('error', (() => value) as unknown as ErrorInterceptor);
          for (const phase of ['success', 'error']) {
            a.on(`rz:fetch:${phase}`, () => events.push(phase));
          }
        },
      });

      const { error } = await app.fetch('/api/fail');

      expect(error).toMatchObject({ code: 503 });
      expect(events).toEqual(['error']);
    },
  );

  it('fails the request as NETWORK_ERROR when a request interceptor throws', async () => {
    const boom = new Error('no token');
    const { app } = await mount('', {
      setup: (a) =>
        a.interceptor('request', () => {
          throw boom;
        }),
    });
    // Never sent: an unmocked /api/ request would fail the test in afterEach.
    const { error } = await app.fetch('/api/never');
    expect(error?.code).toBe('NETWORK_ERROR');
    expect(error?.original).toBe(boom);
  });

  it('skips every phase with skipInterceptors', async () => {
    worker.use(http.get('/api/raw', () => HttpResponse.json({ v: 1 })));
    const request = vi.fn();
    const { app } = await mount('', {
      setup: (a) => {
        a.interceptor('request', request);
        a.interceptor('response', () => 'changed');
      },
    });
    const { data } = await app.fetch('/api/raw', { skipInterceptors: true });
    expect(request).not.toHaveBeenCalled();
    expect(data).toEqual({ v: 1 });
  });

  it('stops running after its teardown is called', async () => {
    worker.use(http.get('/api/x', () => HttpResponse.json({})));
    const request = vi.fn();
    let off: () => void = () => {};
    const { app } = await mount('', {
      setup: (a) => {
        off = a.interceptor('request', request);
      },
    });
    await app.fetch('/api/x');
    off();
    await app.fetch('/api/x');
    expect(request).toHaveBeenCalledOnce();
  });

  it('sees the merge-patch Content-Type on a push config', async () => {
    worker.use(http.patch('/api/s', () => HttpResponse.json({})));
    const headers = vi.fn();
    const { app } = await mount('', {
      plugins: [sync],
      setup: (a) => {
        a.store('s', { v: 0 }, { url: '/api/s' });
        a.interceptor('request', (config) => {
          headers({ ...config.headers });
        });
      },
    });
    app.stores.get('s')!.v = 1;
    await app.stores.push('s');
    expect(headers).toHaveBeenCalledWith(
      expect.objectContaining({ 'Content-Type': 'application/merge-patch+json' }),
    );
  });

  it('runs the error chain once when an error interceptor throws', async () => {
    worker.use(http.get('/api/fail', () => new HttpResponse(null, { status: 503 })));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const codes: unknown[] = [];
    const { app } = await mount('', {
      setup: (a) =>
        a.interceptor('error', (error) => {
          codes.push(error.code);
          throw new Error('boom');
        }),
    });
    const { error } = await app.fetch('/api/fail');
    expect(codes).toEqual([503]);
    expect(error?.code).toBe('INTERNAL_ERROR');
  });

  it("doesn't run the error chain for a canceled request", async () => {
    const onError = vi.fn();
    const { app } = await mount('', {
      setup: (a) => a.interceptor('error', onError),
    });
    const { error } = await app.fetch('/api/ok', { signal: AbortSignal.abort() });
    expect(error?.code).toBe('CANCELED');
    expect(onError).not.toHaveBeenCalled();
  });

  it("doesn't run the error chain when a response interceptor throws", async () => {
    worker.use(http.get('/api/ok', () => HttpResponse.json({ v: 1 })));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const onError = vi.fn((error) => error);
    const { app } = await mount('', {
      setup: (a) => {
        a.interceptor('response', () => {
          throw new Error('bad shape');
        });
        a.interceptor('error', onError);
      },
    });
    const { error } = await app.fetch('/api/ok');
    expect(onError).not.toHaveBeenCalled();
    expect(error?.code).toBe('INTERNAL_ERROR');
  });

  it('fires :error between :start and :end when a fetch throws', async () => {
    worker.use(http.get('/api/ok', () => HttpResponse.json({ v: 1 })));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const events: string[] = [];
    const { app } = await mount('', {
      setup: (a) => {
        for (const phase of ['start', 'success', 'error', 'abort', 'end']) {
          a.on(`rz:fetch:${phase}`, () => events.push(phase));
        }
        a.interceptor('response', () => {
          throw new Error('bad shape');
        });
      },
    });
    const { error } = await app.fetch('/api/ok');
    expect(error?.code).toBe('INTERNAL_ERROR');
    expect(events).toEqual(['start', 'error', 'end']);
  });
});

describe('a request that cannot be built', () => {
  const circular: Record<string, unknown> = {};
  circular.self = circular;

  it.each([
    ['a circular body', { method: 'POST', body: circular }],
    ['an invalid header value', { headers: { 'X-Token': 'a\nb' } }],
  ])('sends %s to the error interceptors', async (_, options) => {
    const intercepted = vi.fn();
    const { app } = await mount('', {
      setup: (a) => {
        a.interceptor('error', (error) => {
          intercepted(error.code);
          return error;
        });
      },
    });

    const { error } = await app.fetch('/api/thing', options);

    expect(error?.code).toBe('INVALID_REQUEST');
    expect(intercepted).toHaveBeenCalledExactlyOnceWith('INVALID_REQUEST');
  });
});
