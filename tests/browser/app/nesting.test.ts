import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import type { RouseApp, RouseConfig } from '../../../src/app';
import { rouse } from '../../../src/index';
import { mount, nextFrame } from '../helpers/mount';

const OVERLAP = /Nested apps aren't supported/;

/** Apps and elements created outside `mount()`, cleaned up after each test. */
const apps: RouseApp[] = [];
const elements: Element[] = [];

afterEach(() => {
  apps.splice(0).forEach((app) => app.destroy());
  elements.splice(0).forEach((el) => el.remove());
  vi.restoreAllMocks();
});

/** Creates an app without starting it. */
function create(config?: RouseConfig) {
  const app = rouse(config);
  apps.push(app);
  return app;
}

/** Returns a detached `<div>` holding `html`. */
function detached(html = '') {
  const el = document.createElement('div');
  el.innerHTML = html;
  elements.push(el);
  return el;
}

/** Returns a `<div>` holding `html`, appended to the page. */
function attached(html = '') {
  const el = detached(html);
  document.body.append(el);
  return el;
}

describe('rouse() on a root that overlaps another app', () => {
  it('throws inside a started app, without claiming the root', async () => {
    const { $ } = await mount('<section><div id="inner"></div></section>');
    const inner = $('#inner');
    const install = vi.fn();

    expect(() =>
      create({ root: inner, plugins: [{ name: 'sync', version: __VERSION__, install }] }),
    ).toThrow(OVERLAP);

    expect(install).not.toHaveBeenCalled();
    expect(inner.hasAttribute('data-rouse-app')).toBe(false);
  });

  it('throws around a started app, which keeps working', async () => {
    const { app, root, $ } = await mount('<b data-rz-text="@label.text"></b>', {
      stores: { label: { text: 'one' } },
    });
    const outer = attached();
    outer.append(root);

    expect(() => create({ root: outer })).toThrow(OVERLAP);

    app.stores.get('label')!.text = 'two';
    expect($('b').textContent).toBe('two');
  });

  it('throws inside an app on the default root', () => {
    create();

    expect(() => create({ root: attached() })).toThrow(OVERLAP);
  });

  it('throws on the default root when the page already has an app', () => {
    create({ root: attached() });

    expect(() => create()).toThrow(OVERLAP);
  });

  it('throws when the other app never started', () => {
    const outer = attached('<div></div>');
    create({ root: outer });

    expect(() => create({ root: outer.querySelector('div')! })).toThrow(OVERLAP);
  });

  it('throws when neither root is in the document', () => {
    const outer = detached('<div></div>');
    create({ root: outer.querySelector('div')! });

    expect(() => create({ root: outer })).toThrow(OVERLAP);
  });

  // A second copy of Rouse keeps its own registry, so only the attribute shows its apps
  it('throws around a root marked by another copy of Rouse', () => {
    const outer = attached('<div data-rouse-app></div>');

    expect(() => create({ root: outer })).toThrow(OVERLAP);
  });

  it('allows sibling roots', () => {
    create({ root: attached() });

    expect(() => create({ root: attached() })).not.toThrow();
  });
});

describe('rouse() after the other app is destroyed', () => {
  it('allows a root inside its root', async () => {
    const { app, $ } = await mount('<div id="inner"></div>');
    app.destroy();

    expect(() => create({ root: $<HTMLElement>('#inner') })).not.toThrow();
  });

  it('allows a root around its root', async () => {
    const { app, root } = await mount('');
    const outer = attached();
    outer.append(root);
    app.destroy();

    expect(() => create({ root: outer })).not.toThrow();
  });
});

describe('start() on a root that overlaps another app by then', () => {
  // Appending a root into a started app is reported too
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('throws before rz:app:start, then works once the root moves out', async () => {
    const { root: outer } = await mount('');
    const root = detached('<b data-rz-text="@label.text"></b>');
    const app = create({ root });
    app.store('label', { text: 'inner' });
    const started = vi.fn();
    app.on('rz:app:start', started);

    outer.append(root);
    expect(() => app.start()).toThrow(OVERLAP);
    expect(started).not.toHaveBeenCalled();

    document.body.append(root);
    app.start();
    expect(started).toHaveBeenCalledOnce();
    expect(root.textContent).toBe('inner');
  });

  it('throws for the outer app too', () => {
    const outerRoot = attached();
    const innerRoot = detached();
    const outer = create({ root: outerRoot });
    create({ root: innerRoot });

    outerRoot.append(innerRoot);

    expect(() => outer.start()).toThrow(OVERLAP);
  });

  it('leaves destroy() able to release the root', async () => {
    const { root: outer } = await mount('');
    const root = detached();
    const app = create({ root });
    outer.append(root);
    expect(() => app.start()).toThrow(OVERLAP);

    app.destroy();

    expect(root.hasAttribute('data-rouse-app')).toBe(false);
  });
});

describe('an app root added inside a started app', () => {
  const LABEL = '<b data-rz-text="@label.text"></b>';

  /** Mounts an outer app with a `label` store, and captures error reports. */
  async function mountOuter() {
    const report = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { root } = await mount('', { stores: { label: { text: 'outer' } } });
    return { outer: root, report };
  }

  it('is reported and left unbound by the outer app', async () => {
    const { outer, report } = await mountOuter();
    const root = detached(LABEL);
    create({ root });

    outer.append(root);
    await nextFrame();

    expect(report).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(OVERLAP), root);
    expect(root.textContent).toBe('');
  });

  it('is reported along with the wrapper it arrives in, which stays unbound', async () => {
    const { outer, report } = await mountOuter();
    const wrapper = detached(`${LABEL}<div></div>`);
    create({ root: wrapper.querySelector('div')! });
    const other = detached(LABEL);

    outer.append(wrapper, other);
    await nextFrame();

    expect(report).toHaveBeenCalledExactlyOnceWith(
      expect.stringMatching(OVERLAP),
      wrapper,
    );
    expect(wrapper.textContent).toBe('');
    expect(other.textContent).toBe('outer');
  });
});

describe('an element detached from an app and given its own in the same task', () => {
  it.each([
    ['outside a scope', '<section>'],
    ['in a scope', '<section data-rz-scope="outer">'],
  ])('is bound only by its new app when it was %s', async (_, section) => {
    const disconnect = vi.fn();
    const { app: previous, $ } = await mount(
      `${section}<div id="region">
         <b data-rz-text="@label.text"></b><p data-rz-scope="card"></p>
       </div></section>`,
      {
        stores: { label: { text: 'previous' } },
        scopes: { outer: () => ({}), card: () => ({ disconnect }) },
      },
    );
    const root = $('#region');
    const label = $('b');
    elements.push(root);

    root.remove();
    const next = create({ root });
    next.store('label', { text: 'next' });
    next.scope('card', () => ({}));
    document.body.append(root);
    next.start();
    await nextFrame();
    previous.stores.get('label')!.text = 'previous, edited';

    expect(label.textContent).toBe('next');
    expect(disconnect).toHaveBeenCalledOnce();
  });
});
