import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { dispatch, reactive, rouse } from '../../../src/index';
import { sync } from '../../../src/plugins/sync';
import type { ScopeCtx } from '../../../src/types';
import { mount, nextFrame } from '../helpers/mount';
import { delay, HttpResponse, http, worker } from '../helpers/network';

const PATHS = ['on page load', 'inserted'] as const;
type Path = (typeof PATHS)[number];

/** Mounts `html` with the app, or inserts it into the root once the app is ready. */
async function mountBy(path: Path, html: string, options: Parameters<typeof mount>[1]) {
  const mounted = await mount(path === 'inserted' ? '' : html, options);
  if (path === 'inserted') {
    mounted.root.innerHTML = html;
    await nextFrame();
  }
  return mounted;
}

/** The path and query of each request to `/api/`, in arrival order. */
let requests: string[] = [];

beforeEach(() => {
  requests = [];
  worker.use(
    http.get('/api/*', ({ request }) => {
      const { pathname, search } = new URL(request.url);
      requests.push(pathname.replace('/api/', '') + search);
      return new HttpResponse(null, { status: 204 });
    }),
  );
});

/** Types `value` into `input`, as a user does. */
function type(input: HTMLInputElement, value: string) {
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

describe('start()', () => {
  it('binds and connects scopes before it returns', async () => {
    const connect = vi.fn();
    // `mount()` calls `start()` before its first await
    const mounting = mount(
      `<section data-rz-scope="s" id="sync"><b data-rz-text="v"></b></section>`,
      {
        scopes: { s: () => ({ v: 'bound', connect }) },
      },
    );

    expect(document.querySelector('#sync b')!.textContent).toBe('bound');
    expect(connect).toHaveBeenCalledOnce();
    await mounting;
  });
});

describe('mount order', () => {
  /** Logs each step as `region` mounts, with its state in a scope or in a store. */
  async function steps(path: Path, where: 'scope' | 'store') {
    const log: string[] = [];
    const state = {
      get text() {
        log.push('bind');
        return '';
      },
      onReady: () => log.push('rz-on ready'),
      onMedia: () => log.push('rz-on media'),
    };
    const at = where === 'store' ? '@st.' : '';
    await mountBy(
      path,
      `<section ${where === 'scope' ? 'data-rz-scope="s"' : ''}>
        <i data-rz-fetch="ready: /api/ready" data-rz-place="null"></i>
        <i data-rz-fetch="media-[all]: /api/media" data-rz-place="null"></i>
        <b data-rz-text="${at}text" data-rz-on="ready: ${at}onReady, media-[all]: ${at}onMedia"></b>
      </section>`,
      {
        stores: where === 'store' ? { st: state } : {},
        scopes: {
          s: () => {
            log.push('setup');
            return Object.defineProperties(
              { connect: () => log.push('connect') },
              Object.getOwnPropertyDescriptors(state),
            );
          },
        },
        setup: (app) => {
          app.on('rz:scope:connect', () => log.push('rz:scope:connect'));
          app.on('rz:fetch:config', (e) => {
            log.push(`request ${e.detail.config.url.split('/').pop()}`);
          });
        },
      },
    );
    await expect.poll(() => requests.length).toBe(2);
    return log;
  }

  it.each(PATHS)('is the same inside and outside a scope, %s', async (path) => {
    const inside = await steps(path, 'scope');
    requests = [];
    const outside = await steps(path, 'store');

    expect(inside.slice(0, 4)).toEqual(['setup', 'bind', 'connect', 'rz:scope:connect']);
    expect(inside.slice(4).toSorted()).toEqual([
      'request media',
      'request ready',
      'rz-on media',
      'rz-on ready',
    ]);
    expect(outside).toEqual(['bind', ...inside.slice(4)]);
  });

  it.each(PATHS)(
    'sets up and connects scopes in rendered rows in document order, %s',
    async (path) => {
      const log: string[] = [];
      const scope = ({ host }: ScopeCtx) => {
        log.push(`setup ${host.id}`);
        return { one: true, connect: () => log.push(`connect ${host.id}`) };
      };
      await mountBy(
        path,
        `<section id="outer" data-rz-scope="s">
        <template data-rz-render="one">
          <div id="row" data-rz-scope="s">
            <template data-rz-render="one"><p id="inner" data-rz-scope="s"></p></template>
          </div>
        </template>
      </section>
      <section id="later" data-rz-scope="s"></section>`,
        { scopes: { s: scope } },
      );

      expect(log).toEqual([
        'setup outer',
        'setup row',
        'setup inner',
        'setup later',
        'connect outer',
        'connect row',
        'connect inner',
        'connect later',
      ]);
    },
  );
});

describe('network directives', () => {
  it.each(PATHS)('send ready requests in document order, %s', async (path) => {
    const sent: string[] = [];
    await mountBy(
      path,
      `<div>
        <i data-rz-pull="ready: @a"></i>
        <section data-rz-scope="">
          <i data-rz-fetch="ready: /api/b" data-rz-place="null"></i>
        </section>
        <i data-rz-pull="ready: @c"></i>
      </div>`,
      {
        plugins: [sync],
        setup: (app) => {
          app.store('a', {}, { url: '/api/a' });
          app.store('c', {}, { url: '/api/c' });
          app.interceptor('request', (config) => {
            sent.push(config.url.split('/').pop()!);
          });
        },
      },
    );

    await expect.poll(() => sent).toEqual(['a', 'b', 'c']);
  });
});

describe('connect()', () => {
  it.each(PATHS)(
    'dispatches events that every directive in the scan hears, %s',
    async (path) => {
      const heard: string[] = [];
      const listen = (name: string, inner = '') =>
        `<i data-rz-on="go|window: hear" data-name="${name}"></i>
       <i data-rz-fetch="go|window: /api/${name}" data-rz-send="tag" data-rz-place="null"></i>${inner}`;
      const state = () => ({
        tag: 't',
        hear: ({ el }: { el: HTMLElement }) => heard.push(el.dataset.name!),
      });
      await mountBy(
        path,
        `<section data-rz-scope="other">${listen('earlier')}</section>
       <section data-rz-scope="sender">
         ${listen('own', `<div data-rz-scope="other">${listen('nested')}</div>`)}
       </section>
       <section data-rz-scope="other">${listen('later')}</section>
       <i data-rz-fetch="go|window: /api/outside" data-rz-place="null"></i>`,
        {
          scopes: {
            other: state,
            sender: () => ({ ...state(), connect: () => dispatch(window, 'go') }),
          },
        },
      );

      expect(heard.toSorted()).toEqual(['earlier', 'later', 'nested', 'own']);
      await expect
        .poll(() => requests.toSorted())
        .toEqual([
          'earlier?tag=t',
          'later?tag=t',
          'nested?tag=t',
          'outside',
          'own?tag=t',
        ]);
    },
  );

  it.each(PATHS)('sends the scope data of a triggerEl, %s', async (path) => {
    await mountBy(
      path,
      `<section data-rz-scope="s"><i data-rz-send="q" data-rz-place="null"></i></section>`,
      {
        scopes: {
          s: ({ app, host }) => ({
            q: 'v',
            connect() {
              void app.fetch('/api/search', { triggerEl: host.querySelector('i')! });
            },
          }),
        },
      },
    );

    await expect.poll(() => requests).toEqual(['search?q=v']);
  });

  it.each(PATHS)(
    'is skipped, with disconnect(), for a host an earlier one removed, %s',
    async (path) => {
      const hooks = { connect: vi.fn(), disconnect: vi.fn() };
      const events = vi.fn();
      let term!: AbortSignal;
      await mountBy(
        path,
        `<div><p data-rz-scope="remover"></p><p id="gone" data-rz-scope="gone"></p></div>`,
        {
          scopes: {
            remover: ({ host }) => ({ connect: () => host.nextElementSibling!.remove() }),
            gone: (ctx) => {
              term = ctx.term;
              return hooks;
            },
          },
          setup: (app) => {
            const record = (e: CustomEvent) => {
              if (e.detail.host.id === 'gone') {
                events();
              }
            };
            app.on('rz:scope:connect', record);
            app.on('rz:scope:disconnect', record);
          },
        },
      );

      await expect.poll(() => term.aborted).toBe(true);
      expect(hooks.connect).not.toHaveBeenCalled();
      expect(hooks.disconnect).not.toHaveBeenCalled();
      expect(events).not.toHaveBeenCalled();
    },
  );

  it('is skipped once an earlier one destroys the app', async () => {
    const connect = vi.fn();
    await mountBy(
      'inserted',
      `<p data-rz-scope="destroyer"></p><p data-rz-scope="later"></p>`,
      {
        scopes: {
          destroyer: ({ app }) => ({ connect: () => app.destroy() }),
          later: () => ({ connect }),
        },
      },
    );

    expect(connect).not.toHaveBeenCalled();
  });
});

describe('triggers already satisfied when a scope is inserted', () => {
  const MARKUP = `<section data-rz-scope="s"><i data-rz-on="ready: fire, media-[all]: fire"></i></section>`;

  it('fire after connect()', async () => {
    const log: string[] = [];
    await mountBy('inserted', MARKUP, {
      scopes: {
        s: () => ({ fire: () => log.push('fire'), connect: () => log.push('connect') }),
      },
    });

    expect(log).toEqual(['connect', 'fire', 'fire']);
  });

  it("don't fire if the app is destroyed first", async () => {
    const fire = vi.fn();
    await mountBy('inserted', MARKUP, {
      scopes: { s: ({ app }) => ({ fire, connect: () => app.destroy() }) },
    });

    expect(fire).not.toHaveBeenCalled();
  });
});

describe('request data from a scope', () => {
  it.each(PATHS)('is sent by a trigger already satisfied, %s', async (path) => {
    await mountBy(
      path,
      `<section data-rz-scope="s">
        <i data-rz-fetch="media-[all]: /api/search" data-rz-send="q" data-rz-place="null"></i>
      </section>`,
      { scopes: { s: () => ({ q: 'v' }) } },
    );

    await expect.poll(() => requests).toEqual(['search?q=v']);
  });

  it.each(PATHS)(
    'is current when rz-model writes on the same event, %s',
    async (path) => {
      const { $ } = await mountBy(
        path,
        `<section data-rz-scope="s">
        <input data-rz-model="form.q" data-rz-fetch="input: /api/search" data-rz-send="form.q" data-rz-place="null">
      </section>`,
        { scopes: { s: () => ({ form: reactive({ q: 'old' }) }) } },
      );

      type($('input'), 'new');

      await expect.poll(() => requests).toEqual(['search?q=new']);
    },
  );
});

describe('a scope in a rendered row', () => {
  const LIST = `
    <template data-rz-render="rows">
      <div data-rz-scope="row">
        <input data-rz-model="form.q" data-rz-fetch="input: /api/search" data-rz-send="form.q" data-rz-place="null">
        <i data-rz-on="go|window: hear"></i>
      </div>
    </template>`;
  const hear = vi.fn();
  const scopes = {
    list: () => ({ rows: [1], connect: () => dispatch(window, 'go') }),
    row: () => ({ form: reactive({ q: 'old' }), hear }),
  };

  afterEach(() => hear.mockClear());

  it.each(PATHS)('sends current data and hears its outer connect(), %s', async (path) => {
    const { $ } = await mountBy(path, `<section data-rz-scope="list">${LIST}</section>`, {
      scopes,
    });
    expect(hear).toHaveBeenCalledOnce();

    type($('input'), 'new');
    await expect.poll(() => requests).toEqual(['search?q=new']);
  });

  it.each([
    ['its template', LIST],
    ['a parent of its template', `<div>${LIST}</div>`],
  ])('sends current data when %s is inserted into a scope', async (_, html) => {
    const { $ } = await mount(`<section data-rz-scope="list"></section>`, { scopes });
    $('section').innerHTML = html;
    await nextFrame();

    type($('input'), 'new');

    await expect.poll(() => requests).toEqual(['search?q=new']);
  });
});

describe('a scope that fails to set up', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  it('leaves the rest of the page mounted when setup is async', async () => {
    let term!: AbortSignal;
    const async = async (ctx: ScopeCtx) => {
      term = ctx.term;
      return {};
    };
    const { $, app } = await mount(
      `<section data-rz-scope="async"></section>
       <section data-rz-scope="ok"><b data-rz-text="v"></b></section>
       <i data-rz-fetch="ready: /api/after" data-rz-place="null"></i>`,
      { scopes: { async: async as any, ok: () => ({ v: 'bound' }) } },
    );

    expect(console.error).toHaveBeenCalledExactlyOnceWith(
      expect.any(String),
      $('[data-rz-scope="async"]'),
      expect.objectContaining({
        message: expect.stringContaining('must be synchronous'),
      }),
    );
    expect(app.isReady).toBe(true);
    expect($('b').textContent).toBe('bound');
    await expect.poll(() => requests).toEqual(['after']);

    $('[data-rz-scope="async"]').remove();
    await expect.poll(() => term.aborted).toBe(true);
  });

  it.each(PATHS)('is tried once in a rendered row, %s', async (path) => {
    const async = vi.fn(async () => ({}));
    const throws = vi.fn(() => {
      throw new Error('boom');
    });
    await mountBy(
      path,
      `<section data-rz-scope="list">
        <template data-rz-render="rows">
          <p data-rz-scope="async"></p><p data-rz-scope="throws"></p><p data-rz-scope="unknown"></p>
        </template>
      </section>`,
      { scopes: { list: () => ({ rows: [1] }), async: async as any, throws } },
    );
    await nextFrame();

    expect(async).toHaveBeenCalledOnce();
    expect(throws).toHaveBeenCalledOnce();
    expect(console.warn).toHaveBeenCalledOnce();
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('unknown'));
  });

  it.each(['throws', 'unknown'])('keeps its requests working: %s', async (name) => {
    const { $ } = await mount(
      `<section data-rz-scope="${name}">
        <button data-rz-fetch="click: /api/click" data-rz-place="null"></button>
      </section>`,
      {
        scopes: {
          throws: () => {
            throw new Error('boom');
          },
        },
      },
    );

    $('button').click();

    await expect.poll(() => requests).toEqual(['click']);
  });
});

describe('setup()', () => {
  it('that destroys the app tears down its scope and leaves the element reusable', async () => {
    let term!: AbortSignal;
    const { root, $ } = await mountBy(
      'inserted',
      `<p data-rz-scope="s"><b data-rz-text="v"></b></p>`,
      {
        scopes: {
          s: (ctx) => {
            term = ctx.term;
            ctx.app.destroy();
            return { v: 'first' };
          },
        },
      },
    );
    expect(term.aborted).toBe(true);

    const next = rouse({ root });
    next.scope('s', () => ({ v: 'second' }));
    next.start();
    expect($('b').textContent).toBe('second');
    next.destroy();
  });

  it.each(PATHS)('never runs for a host an earlier setup removed, %s', async (path) => {
    const setup = vi.fn(() => ({}));
    await mountBy(
      path,
      `<div><p data-rz-scope="remover"></p><p data-rz-scope="gone"></p></div>`,
      {
        scopes: {
          remover: ({ host }) => {
            host.nextElementSibling!.remove();
            return {};
          },
          gone: setup,
        },
      },
    );
    await delay(20);

    expect(setup).not.toHaveBeenCalled();
  });
});
