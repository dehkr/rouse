import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { mount, nextMicrotask } from '../helpers/mount';

/** Sets `document.visibilityState` and fires `visibilitychange`, as a tab switch does. */
function setVisibility(state: DocumentVisibilityState) {
  Object.defineProperty(document, 'visibilityState', {
    value: state,
    configurable: true,
  });
  document.dispatchEvent(new Event('visibilitychange'));
}

describe('page-visible and page-hidden', () => {
  afterEach(() => {
    // Drop the own property so the prototype's getter reports the real state again
    delete (document as { visibilityState?: unknown }).visibilityState;
  });

  async function mountWith(trigger: string) {
    const fired = vi.fn();
    const mounted = await mount(
      `<div data-rz-scope="page"><b data-rz-on="${trigger}: fire"></b></div>`,
      { scopes: { page: () => ({ fire: fired }) } },
    );
    return { fired, ...mounted };
  }

  it('fires page-visible when the page is shown, not when it is hidden or at start', async () => {
    const { fired } = await mountWith('page-visible');
    expect(fired).not.toHaveBeenCalled();

    setVisibility('hidden');
    expect(fired).not.toHaveBeenCalled();

    setVisibility('visible');
    expect(fired).toHaveBeenCalledOnce();
  });

  it('fires page-hidden when the page is hidden, not when it is shown', async () => {
    const { fired } = await mountWith('page-hidden');

    setVisibility('hidden');
    expect(fired).toHaveBeenCalledOnce();

    setVisibility('visible');
    expect(fired).toHaveBeenCalledOnce();
  });

  it('fires on every transition, or the first with once', async () => {
    const each = await mountWith('page-visible');
    const first = await mountWith('page-visible|once');

    for (const state of ['hidden', 'visible', 'hidden', 'visible'] as const) {
      setVisibility(state);
    }
    expect(each.fired).toHaveBeenCalledTimes(2);
    expect(first.fired).toHaveBeenCalledOnce();
  });

  it('stops firing once the app is destroyed', async () => {
    const { fired, app } = await mountWith('page-hidden');
    app.destroy();

    setVisibility('hidden');
    expect(fired).not.toHaveBeenCalled();
  });

  it('fires from app.on', async () => {
    const fired = vi.fn();
    const { app } = await mount('');
    app.on('page-visible', fired);

    setVisibility('hidden');
    setVisibility('visible');
    expect(fired).toHaveBeenCalledOnce();
  });
});

describe('ready and media once their condition holds', () => {
  it.each(['ready', { media: 'all' }] as const)(
    'fires after the code that registered it: %o',
    async (trigger) => {
      const fired = vi.fn();
      const { app } = await mount('');

      app.on(trigger as 'ready', fired);
      expect(fired).not.toHaveBeenCalled();

      await nextMicrotask();
      expect(fired).toHaveBeenCalledOnce();
    },
  );

  it.each(['ready', { media: 'all' }] as const)(
    "doesn't fire if removed first: %o",
    async (trigger) => {
      const fired = vi.fn();
      const { app } = await mount('');

      app.on(trigger as 'ready', fired)();
      await nextMicrotask();

      expect(fired).not.toHaveBeenCalled();
    },
  );

  it('fires a matching media query once with once', async () => {
    const fired = vi.fn();
    const { app } = await mount('');

    app.on({ media: 'all' }, fired, { once: true });
    await nextMicrotask();

    expect(fired).toHaveBeenCalledOnce();
  });
});

describe('timeout and interval', () => {
  const nextTask = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));

  it('fires a zero timeout on the next task, not synchronously', async () => {
    const fired = vi.fn();
    const { app } = await mount('');
    app.on({ timeout: 0 }, fired);
    expect(fired).not.toHaveBeenCalled();

    await nextTask();
    expect(fired).toHaveBeenCalledOnce();
  });

  it('fires timeout-[0] from markup', async () => {
    const fired = vi.fn();
    await mount(
      `<div data-rz-scope="page"><b data-rz-on="timeout-[0]: fire"></b></div>`,
      {
        scopes: { page: () => ({ fire: fired }) },
      },
    );

    await nextTask();
    expect(fired).toHaveBeenCalledOnce();
  });

  it('warns and never fires a zero interval', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fired = vi.fn();
    const { app } = await mount('');
    app.on({ interval: 0 }, fired);

    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('interval'),
      expect.anything(),
    );
    await nextTask(20);
    expect(fired).not.toHaveBeenCalled();
  });

  it('fires a negative timeout on the next task, as setTimeout does', async () => {
    const fired = vi.fn();
    const { app } = await mount('');
    app.on({ timeout: -5 }, fired);

    await nextTask();
    expect(fired).toHaveBeenCalledOnce();
  });

  it('warns and never fires a negative interval', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fired = vi.fn();
    const { app } = await mount('');
    app.on({ interval: -5 }, fired);

    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('interval'),
      expect.anything(),
    );
    await nextTask(20);
    expect(fired).not.toHaveBeenCalled();
  });
});
