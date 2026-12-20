import { describe, expect, it, vi } from 'vite-plus/test';
import { delay, HttpResponse, http, worker } from '../helpers/network';
import { mount as mountCore } from '../helpers/mount';
import { sync } from '../../../src/plugins/sync';
import type { RouseApp } from '../../../src/app';
import type { ResolvedRequest } from '../../../src/types';

const mount: typeof mountCore = (html, options) =>
  mountCore(html, { ...options, plugins: [sync] });

/** Records the resolved config of every pull. */
function recordPulls(app: RouseApp): ResolvedRequest[] {
  const configs: ResolvedRequest[] = [];
  app.on('rz:pull:config', (e) => configs.push({ ...e.detail.config }));
  return configs;
}

describe('rz-request on a store script', () => {
  it('applies to every push and pull of the store', async () => {
    const seen: string[] = [];
    const hang = async ({ request }: { request: Request }) => {
      seen.push(`${request.method} ${request.credentials}`);
      // Outlasts the timeout. An infinite delay would keep `worker.stop()` waiting.
      await delay(200);
      return HttpResponse.json({});
    };
    worker.use(http.patch('/api/s', hang), http.get('/api/s', hang));
    const { app } = await mount(
      `<script type="application/json" data-rz-store="s: /api/s"
        data-rz-request="timeout: 20ms, credentials: omit">{ "v": 0 }</script>`,
    );

    await app.stores.push('s');
    expect(app.stores.status('s')!.error?.code).toBe('TIMEOUT');
    await app.stores.pull('s');
    expect(app.stores.status('s')!.error?.code).toBe('TIMEOUT');
    expect(seen).toEqual(['PATCH omit', 'GET omit']);
  });

  it('yields to app.stores.config() and per-call options', async () => {
    worker.use(http.get('/api/s', () => HttpResponse.json({})));
    let configs: ResolvedRequest[] = [];
    const { app } = await mount(
      `<script type="application/json" data-rz-store="s: /api/s"
        data-rz-request="timeout: 5s, credentials: omit, cache: no-store">{}</script>`,
      { setup: (a) => (configs = recordPulls(a)) },
    );

    await app.stores.pull('s');
    app.stores.config('s', { credentials: 'include' });
    await app.stores.pull('s');
    await app.stores.pull('s', { timeout: 1000 });

    expect(
      configs.map(({ timeout, credentials, cache }) => [timeout, credentials, cache]),
    ).toEqual([
      [5000, 'omit', 'no-store'],
      [5000, 'include', 'no-store'],
      [1000, 'include', 'no-store'],
    ]);
  });

  it('is cleared by a re-declared script that omits it, including config() values', async () => {
    worker.use(http.get('/api/s', () => HttpResponse.json({})));
    let configs: ResolvedRequest[] = [];
    const { app, root, $ } = await mount(
      `<script type="application/json" data-rz-store="s: /api/s"
        data-rz-request="timeout: 5s" data-rz-headers="X-Tenant: 1">{ "v": 1 }</script>`,
      { setup: (a) => (configs = recordPulls(a)) },
    );
    app.stores.config('s', { credentials: 'omit', referrerPolicy: 'no-referrer' });
    await app.stores.pull('s');

    $('script').remove();
    root.insertAdjacentHTML(
      'afterbegin',
      `<script type="application/json" data-rz-store="s: /api/s">{ "v": 2 }</script>`,
    );
    await expect.poll(() => app.stores.get('s')!.v).toBe(2);
    await app.stores.pull('s');

    const pick = ({
      timeout,
      credentials,
      referrerPolicy,
      headers,
    }: ResolvedRequest) => ({
      timeout,
      credentials,
      referrerPolicy,
      tenant: headers['X-Tenant'],
    });
    expect(configs.map(pick)).toEqual([
      { timeout: 5000, credentials: 'omit', referrerPolicy: 'no-referrer', tenant: '1' },
      // `referrerPolicy` isn't an `rz-request` key, so the script doesn't own it
      {
        timeout: app.config.timeout,
        credentials: app.config.credentials,
        referrerPolicy: 'no-referrer',
        tenant: undefined,
      },
    ]);
  });

  it('warns for an unknown key', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { $ } = await mount(
      `<script type="application/json" data-rz-store="s: /api/s"
        data-rz-request="retries: 3">{}</script>`,
    );

    expect(warn).toHaveBeenCalledWith(
      `[Rouse] rz-request: unknown key 'retries'. Ignoring.`,
      $('script'),
    );
  });
});

describe('app.stores.config() headers', () => {
  /** Mounts a synced store whose script sets two headers, and records each pull's. */
  async function mountWithHeaders() {
    const seen: Array<[string | null, string | null]> = [];
    worker.use(
      http.get('/api/s', ({ request }) => {
        seen.push([request.headers.get('X-CSRF'), request.headers.get('X-Tenant')]);
        return HttpResponse.json({});
      }),
    );
    const { app } = await mount(
      `<script type="application/json" data-rz-store="s: /api/s"
        data-rz-headers="X-CSRF: abc, X-Tenant: 1">{}</script>`,
    );
    return { app, seen };
  }

  it('merges headers per key, keeping the other script headers', async () => {
    const { app, seen } = await mountWithHeaders();
    app.stores.config('s', { headers: { 'X-Tenant': '2' } });
    app.stores.config('s', { timeout: 1000 });
    await app.stores.pull('s');

    expect(seen).toEqual([['abc', '2']]);
  });

  it('removes a header set to null', async () => {
    const { app, seen } = await mountWithHeaders();
    app.stores.config('s', { headers: { 'X-CSRF': null } });
    await app.stores.pull('s');

    expect(seen).toEqual([[null, '1']]);
  });
});

describe('rz-request on an rz-push trigger', () => {
  it('is ignored with a warning', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { $ } = await mount(
      `<button data-rz-push="click: @s" data-rz-request="timeout: 5s">Save</button>`,
      { setup: (a) => a.store('s', { v: 0 }, { url: '/api/s' }) },
    );

    expect(warn).toHaveBeenCalledWith(
      `[Rouse] rz-push: data-rz-request is ignored. Set request options on the store's <script> element.`,
      $('button'),
    );
  });
});
