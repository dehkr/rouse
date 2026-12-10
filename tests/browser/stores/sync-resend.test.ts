/*
 * A push or pull that an error interceptor resends is one request to the store: one
 * terminal event, one outcome applied, and held pushes waiting for the last attempt.
 */

import { describe, expect, it } from 'vite-plus/test';
import { delay, HttpResponse, http, worker } from '../helpers/network';
import { mount } from '../helpers/mount';
import { sync } from '../../../src/plugins/sync';
import type { ErrorInterceptor } from '../../../src/types';

/** Resends every failure except `CANCELED` once, after `backoff`. */
function retryOnce(backoff?: (signal: AbortSignal) => Promise<void>): ErrorInterceptor {
  const retried = new WeakSet<object>();
  return async (error, config, { resend, signal }) => {
    if (error.code === 'CANCELED' || retried.has(config)) {
      return error;
    }
    retried.add(config);
    await backoff?.(signal);
    return resend();
  };
}

/** Fails the first PATCH with a 503, then echoes each body with `rev` set to the request count. */
function serveFlakyPatch() {
  const requests: string[] = [];
  worker.use(
    http.patch('/api/s', async ({ request }) => {
      const body = (await request.json()) as Record<string, unknown>;
      requests.push(JSON.stringify(body));
      return requests.length === 1
        ? new HttpResponse(null, { status: 503 })
        : HttpResponse.json({ ...body, rev: requests.length });
    }),
  );
  return requests;
}

describe('a push resent by an error interceptor', () => {
  it('clears dirty and applies the resent response', async () => {
    const requests = serveFlakyPatch();
    const events: string[] = [];
    const { app } = await mount('', {
      plugins: [sync],
      setup: (a) => {
        a.store('s', { v: 0, rev: 0 }, { url: '/api/s' });
        a.interceptor('error', retryOnce());
        for (const phase of ['success', 'error', 'abort']) {
          a.on(`rz:push:${phase}`, () => events.push(phase));
        }
      },
    });
    const s = app.stores.get('s')!;

    s.v = 1;
    await app.stores.push('s');

    expect(requests).toEqual(['{"v":1,"rev":0}', '{"v":1,"rev":0}']);
    expect({ ...s }).toEqual({ v: 1, rev: 2 });
    expect(app.stores.isDirty('s')).toBe(false);
    expect(app.stores.status('s')!.error).toBeNull();
    expect(events).toEqual(['success']);
  });

  it('sends edits made during the backoff in one follow-up push', async () => {
    const requests = serveFlakyPatch();
    const waiting = Promise.withResolvers<void>();
    const gate = Promise.withResolvers<void>();
    const events: string[] = [];
    const { app } = await mount(
      `<script type="application/json" data-rz-store="s: /api/s"
        data-rz-push="edit-[@s]: @s">{ "v": 0, "rev": 0 }</script>`,
      {
        plugins: [sync],
        setup: (a) => {
          a.interceptor(
            'error',
            retryOnce(async () => {
              waiting.resolve();
              await gate.promise;
            }),
          );
          for (const phase of ['success', 'error', 'abort']) {
            a.on(`rz:push:${phase}`, () => events.push(phase));
          }
        },
      },
    );
    const s = app.stores.get('s')!;

    s.v = 1;
    await waiting.promise;
    s.v = 2;
    await delay(10);
    s.v = 3;
    gate.resolve();

    await expect.poll(() => requests.length).toBe(3);
    await expect.poll(() => app.stores.status('s')!.syncing).toBe(false);
    expect(requests).toEqual(['{"v":1,"rev":0}', '{"v":1,"rev":0}', '{"v":3,"rev":0}']);
    expect({ ...s }).toEqual({ v: 3, rev: 3 });
    expect(app.stores.isDirty('s')).toBe(false);
    expect(events).toEqual(['success', 'success']);
  });
});

describe('a pull resent by an error interceptor', () => {
  it('is canceled by a newer pull during the backoff', async () => {
    let served = 0;
    worker.use(
      http.get('/api/s', () =>
        ++served === 1
          ? new HttpResponse(null, { status: 503 })
          : HttpResponse.json({ v: 9 }),
      ),
    );
    const waiting = Promise.withResolvers<void>();
    const events: string[] = [];
    const { app } = await mount('', {
      plugins: [sync],
      setup: (a) => {
        a.store('s', { v: 0 }, { url: '/api/s' });
        a.interceptor(
          'error',
          retryOnce(
            (signal) =>
              new Promise<void>((resolve) => {
                waiting.resolve();
                signal.addEventListener('abort', () => resolve(), { once: true });
              }),
          ),
        );
        for (const phase of ['success', 'error', 'abort']) {
          a.on(`rz:pull:${phase}`, () => events.push(phase));
        }
      },
    });

    const older = app.stores.pull('s');
    await waiting.promise;
    await app.stores.pull('s');
    await older;

    // The canceled resend sent nothing
    expect(served).toBe(2);
    expect(app.stores.get('s')!.v).toBe(9);
    expect(app.stores.status('s')!.error).toBeNull();
    expect(events.sort()).toEqual(['abort', 'success']);
  });
});
