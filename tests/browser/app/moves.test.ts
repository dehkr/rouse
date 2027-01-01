import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import type { RouseApp } from '../../../src/app';
import { reactive, rouse } from '../../../src/index';
import { delay, HttpResponse, http, worker } from '../helpers/network';
import { mount, nextFrame } from '../helpers/mount';

type MountArgs = Parameters<typeof mount>;
type Started = 'source' | 'destination';

/** Apps created outside `mount()`, destroyed after each test. */
const created: RouseApp[] = [];

afterEach(() => {
  for (const app of created.splice(0)) {
    app.destroy();
    app.root.remove();
  }
});

/** Mounts two sibling apps, starting `first` first. */
async function mountPair(first: Started, source: MountArgs, destination: MountArgs) {
  if (first === 'source') {
    const s = await mount(...source);
    return { source: s, destination: await mount(...destination) };
  }
  const d = await mount(...destination);
  return { source: await mount(...source), destination: d };
}

async function moveBoundElement(first: Started) {
  const { source, destination } = await mountPair(
    first,
    [
      `<span data-rz-text="@label.text"></span>`,
      { stores: { label: { text: 'source' } } },
    ],
    [
      `<section data-rz-scope="s"></section>`,
      { scopes: { s: () => ({}) }, stores: { label: { text: 'destination' } } },
    ],
  );
  const span = source.$('span');

  destination.$('section').append(span);
  await nextFrame();

  source.app.stores.get('label')!.text = 'source, edited';
  destination.app.stores.get('label')!.text = 'destination, edited';
  expect(span.textContent).toBe('destination, edited');
}

async function moveFetchTrigger(first: Started) {
  let served = 0;
  worker.use(
    http.get('/api/ping', () => {
      served++;
      return new HttpResponse('pong');
    }),
  );
  const sent: Started[] = [];
  const recordAs = (name: Started) => ({
    setup: (a: RouseApp) =>
      a.interceptor('request', () => {
        sent.push(name);
      }),
  });
  const { source, destination } = await mountPair(
    first,
    [`<button data-rz-fetch="click: /api/ping"></button>`, recordAs('source')],
    [`<div></div>`, recordAs('destination')],
  );
  const button = source.$('button');

  destination.$('div').append(button);
  await nextFrame();
  button.click();

  await expect.poll(() => served, { timeout: 500 }).toBe(1);
  expect(sent).toEqual(['destination']);
}

async function moveScopeHost(first: Started) {
  const { source, destination } = await mountPair(
    first,
    [
      `<div data-rz-scope="s"><span data-rz-text="name"></span></div>`,
      { scopes: { s: () => ({ name: 'source' }) } },
    ],
    [`<section></section>`, { scopes: { s: () => ({ name: 'destination' }) } }],
  );
  const host = source.$('div');

  destination.$('section').append(host);
  await nextFrame();

  expect(host.querySelector('span')!.textContent).toBe('destination');
}

// A move between apps is a removal from the source app and an insertion into the
// destination app. Each case runs in both start orders, since an observer per app
// would apply the two halves of the move in start order.
describe('an element moved to another app', () => {
  it('binds a bound element in the destination scope, source started first', () =>
    moveBoundElement('source'));

  it('binds a bound element in the destination scope, destination started first', () =>
    moveBoundElement('destination'));

  it('mounts a mounted directive in the destination app, source started first', () =>
    moveFetchTrigger('source'));

  it('mounts a mounted directive in the destination app, destination started first', () =>
    moveFetchTrigger('destination'));

  it('creates the scope from the destination registry, source started first', () =>
    moveScopeHost('source'));

  it('creates the scope from the destination registry, destination started first', () =>
    moveScopeHost('destination'));

  it('binds markup added to a scope host just before the host moved', async () => {
    const source = reactive({ name: 'source' });
    const destination = reactive({ name: 'destination' });
    const { $ } = await mount(`<div data-rz-scope="s"></div>`, {
      scopes: { s: () => ({ state: source }) },
    });
    const { root } = await mount('', { scopes: { s: () => ({ state: destination }) } });
    const host = $('div');

    host.innerHTML = '<span data-rz-text="state.name"></span>';
    root.append(host);
    await nextFrame();

    source.name = 'source, edited';
    expect(host.textContent).toBe('destination');
    destination.name = 'destination, edited';
    expect(host.textContent).toBe('destination, edited');
  });

  it('binds an element moved into an app that starts in the same task', async () => {
    const { app: source, $ } = await mount(`<span data-rz-text="@label.text"></span>`, {
      stores: { label: { text: 'source' } },
    });
    const root = document.createElement('div');
    document.body.append(root);
    const late = rouse({ root });
    created.push(late);
    late.store('label', { text: 'late' });
    const span = $('span');

    root.append(span);
    late.start();
    await nextFrame();

    source.stores.get('label')!.text = 'source, edited';
    late.stores.get('label')!.text = 'late, edited';
    expect(span.textContent).toBe('late, edited');
  });

  it('waits for start() to bind an element passed on to an unstarted app', async () => {
    const { root: source } = await mount('', { stores: { label: { text: 'source' } } });
    const root = document.createElement('div');
    document.body.append(root);
    const late = rouse({ root });
    created.push(late);
    late.store('label', { text: 'late' });
    const span = document.createElement('span');
    span.setAttribute('data-rz-text', '@label.text');

    // Both appends precede the observer, so the source app still reports the first
    source.append(span);
    root.append(span);
    await nextFrame();
    expect(span.textContent).toBe('');

    late.start();
    expect(span.textContent).toBe('late');
  });

  it('fires the events of a request in flight from the app that sent it', async () => {
    worker.use(
      http.get('/api/slow', async () => {
        await delay(50);
        return new HttpResponse('done');
      }),
    );
    const heard: Started[] = [];
    const listenAs = (name: Started) => ({
      setup: (a: RouseApp) => a.on('rz:fetch:end', () => heard.push(name)),
    });
    const { source, destination } = await mountPair(
      'source',
      [`<button data-rz-fetch="click: /api/slow"></button>`, listenAs('source')],
      [`<div></div>`, listenAs('destination')],
    );
    const button = source.$('button');

    button.click();
    destination.$('div').append(button);

    await expect.poll(() => heard).toEqual(['source']);
  });
});

type Move = (host: Element, list: Element, other: Element) => void;

const moves: [string, Move][] = [
  ['within its parent', (host, list) => list.append(host)],
  ['to another parent', (host, _list, other) => other.append(host)],
  [
    'with moveBefore()',
    (host, _list, other) =>
      (
        other as unknown as { moveBefore(node: Node, child: Node | null): void }
      ).moveBefore(host, null),
  ],
];

describe('an element moved within its app', () => {
  it.each(moves)('keeps a scope mounted when its host moves %s', async (_name, move) => {
    const state = reactive({ n: 1 });
    const disconnect = vi.fn();
    const setup = vi.fn(() => ({ state, disconnect }));
    const { $ } = await mount(
      `<ul><li data-rz-scope="card"><span data-rz-text="state.n"></span></li><li></li></ul>
       <ol></ol>`,
      { scopes: { card: setup } },
    );
    const host = $('[data-rz-scope]');

    move(host, $('ul'), $('ol'));
    await nextFrame();
    state.n = 2;

    expect(host.textContent).toBe('2');
    expect(setup).toHaveBeenCalledOnce();
    expect(disconnect).not.toHaveBeenCalled();
  });

  it('binds a bound element to the scope it moves into', async () => {
    const a = reactive({ name: 'a' });
    const b = reactive({ name: 'b' });
    const { $ } = await mount(
      `<div data-rz-scope="a"><span data-rz-text="state.name"></span></div>
       <div data-rz-scope="b" id="b"></div>`,
      { scopes: { a: () => ({ state: a }), b: () => ({ state: b }) } },
    );
    const span = $('span');

    $('#b').append(span);
    await nextFrame();
    expect(span.textContent).toBe('b');

    a.name = 'a, edited';
    b.name = 'b, edited';
    expect(span.textContent).toBe('b, edited');
  });

  it('binds an element moved out of its scope against the stores', async () => {
    const { app, $ } = await mount(
      `<div data-rz-scope="s"><span data-rz-text="@label.text"></span></div><section></section>`,
      { scopes: { s: () => ({}) }, stores: { label: { text: 'one' } } },
    );
    const span = $('span');

    $('section').append(span);
    await nextFrame();
    $('[data-rz-scope]').remove();
    await nextFrame();
    app.stores.get('label')!.text = 'two';

    expect(span.textContent).toBe('two');
  });

  it.each([
    ['outside any scope', '<div>', '<section></section>'],
    [
      'to another scope',
      '<div data-rz-scope="a">',
      '<section data-rz-scope="b"></section>',
    ],
  ])('does not resend a ready request when its trigger moves %s', async (_, from, to) => {
    worker.use(http.get('/api/ping', () => new HttpResponse('pong')));
    let sent = 0;
    const { $ } = await mount(
      `${from}<button data-rz-fetch="ready: /api/ping"></button></div>${to}`,
      {
        scopes: { a: () => ({}), b: () => ({}) },
        setup: (a) =>
          a.interceptor('request', () => {
            sent++;
          }),
      },
    );
    await expect.poll(() => sent).toBe(1);

    $('section').append($('button'));
    await nextFrame();

    expect(sent).toBe(1);
  });

  it('keeps unsaved store edits when the store script moves', async () => {
    const { app, $ } = await mount(
      `<div><script type="application/json" data-rz-store="draft">{"text":"saved"}</script></div>
       <section></section>`,
    );
    app.stores.get('draft')!.text = 'edited';

    $('section').append($('script'));
    await nextFrame();

    expect(app.stores.get('draft')!.text).toBe('edited');
  });

  it('tears down a host reinserted after the observer ran', async () => {
    const disconnect = vi.fn();
    const setup = vi.fn(() => ({ disconnect }));
    const { $ } = await mount(`<div data-rz-scope="card"></div><section></section>`, {
      scopes: { card: setup },
    });
    const host = $('[data-rz-scope]');

    host.remove();
    await nextFrame();
    $('section').append(host);
    await nextFrame();

    expect(disconnect).toHaveBeenCalledOnce();
    expect(setup).toHaveBeenCalledTimes(2);
  });
});
