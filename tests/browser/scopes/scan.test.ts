import { describe, expect, it } from 'vite-plus/test';
import { effect, reactive } from '../../../src/index';
import type { ScopeCtx } from '../../../src/types';
import { mount, nextFrame } from '../helpers/mount';

const HOST = '<div data-rz-scope="s"><section></section></div>';

/** Inserts a bound `<p>` into the scope's `<section>` and scans it. */
function insert({ host, scan }: ScopeCtx): HTMLElement {
  const box = host.querySelector('section')!;
  box.innerHTML = '<p data-rz-text="state.label"></p>';
  scan(box);
  return box.querySelector('p')!;
}

describe('ctx.scan', () => {
  it('binds inserted markup from connect()', async () => {
    let text: string | null = null;

    await mount(HOST, {
      scopes: {
        s: (ctx) => ({
          state: { label: 'bound' },
          connect() {
            text = insert(ctx).textContent;
          },
        }),
      },
    });

    expect(text).toBe('bound');
  });

  it('binds inserted markup from an rz:scope:connect listener', async () => {
    let text: string | null = null;

    await mount(HOST, {
      scopes: {
        s: (ctx) => {
          ctx.app.on(
            ctx.host,
            'rz:scope:connect',
            () => {
              text = insert(ctx).textContent;
            },
            { signal: ctx.term },
          );
          return { state: { label: 'bound' } };
        },
      },
    });

    expect(text).toBe('bound');
  });

  it('binds an element once when its own ready handler scans it', async () => {
    let clicks = 0;
    const { root, $ } = await mount(HOST, {
      scopes: {
        s: (ctx) => ({
          init: () => ctx.scan($('section')),
          hit: () => clicks++,
        }),
      },
    });

    // Added after the app is ready, so `ready` fires while the button is still binding
    root.querySelector('section')!.innerHTML =
      '<button data-rz-on="ready: init, click: hit"></button>';
    await nextFrame();
    $('button').click();

    expect(clicks).toBe(1);
  });

  it('keeps bindings live after the effect that scanned them re-runs', async () => {
    const state = reactive({ label: 'first', run: 0 });
    let ctx!: ScopeCtx;
    const { $ } = await mount(HOST, {
      scopes: {
        s: (context) => {
          ctx = context;
          return { state };
        },
      },
    });

    let inserted = false;
    const stop = effect(() => {
      void state.run;
      if (!inserted) {
        inserted = true;
        insert(ctx);
      }
    });
    state.run++;
    await nextFrame();
    state.label = 'second';
    await nextFrame();

    expect($('p').textContent).toBe('second');
    stop();
  });
});
