/*
 * Each store operation against each request state of an autosaving store. A cell
 * asserts the data, `dirty`, the requests sent, and what the server ends up holding.
 *
 * The store starts as `{ v: 0, w: 0 }`, which the server also holds. Edits change `v`;
 * a pull runs after another client set the server's `w` to 9.
 */

import { describe, expect, it } from 'vite-plus/test';
import { delay, HttpResponse, http, worker } from '../helpers/network';
import { mount } from '../helpers/mount';
import { sync } from '../../../src/plugins/sync';
import type { RouseApp } from '../../../src/app';

type Data = { v: number; w: number };

interface Harness {
  app: RouseApp;
  s: Data;
  server: Data;
}

const STATES = ['idle', 'push in flight', 'pull in flight', 'push failed'] as const;
type State = (typeof STATES)[number];

const OPERATIONS = {
  edit: ({ s }: Harness) => {
    s.v = 2;
  },
  // Away and back in one task: the store's data equals its baseline again
  'edit back to the baseline': ({ s }: Harness) => {
    s.v = 2;
    s.v = 0;
  },
  'revert()': ({ app }: Harness) => {
    app.stores.revert('s');
  },
  pull: ({ app, server }: Harness) => {
    server.w = 9;
    void app.stores.pull('s');
  },
  deposit: ({ app }: Harness) => {
    app.stores.deposit('s', { w: 7 });
  },
  'update()': ({ app }: Harness) => {
    app.stores.update('s', { v: 3, w: 3 });
  },
};
type Operation = keyof typeof OPERATIONS;

interface Expected {
  data: Data;
  dirty: boolean;
  /** Every request, including the one the state started with. */
  requests: string[];
  server: Data;
}

const PATCH = (v: number, w: number) => `PATCH ${JSON.stringify({ v, w })}`;
const at = (v: number, w: number): Data => ({ v, w });

const EXPECTED: Record<State, Record<Operation, Expected>> = {
  idle: {
    edit: { data: at(2, 0), dirty: false, requests: [PATCH(2, 0)], server: at(2, 0) },
    'edit back to the baseline': {
      data: at(0, 0),
      dirty: false,
      requests: [],
      server: at(0, 0),
    },
    'revert()': { data: at(0, 0), dirty: false, requests: [], server: at(0, 0) },
    pull: { data: at(0, 9), dirty: false, requests: ['GET'], server: at(0, 9) },
    deposit: { data: at(0, 7), dirty: false, requests: [], server: at(0, 0) },
    'update()': { data: at(3, 3), dirty: false, requests: [], server: at(0, 0) },
  },
  'push in flight': {
    edit: {
      data: at(2, 0),
      dirty: false,
      requests: [PATCH(1, 0), PATCH(2, 0)],
      server: at(2, 0),
    },
    'edit back to the baseline': {
      data: at(0, 0),
      dirty: false,
      requests: [PATCH(1, 0), PATCH(0, 0)],
      server: at(0, 0),
    },
    // The push already carries the reverted edit, so the store differs from the
    // server once it lands. A revert isn't an edit, so nothing pushes it.
    'revert()': {
      data: at(0, 0),
      dirty: true,
      requests: [PATCH(1, 0)],
      server: at(1, 0),
    },
    // A pull during a push is dropped
    pull: { data: at(1, 0), dirty: false, requests: [PATCH(1, 0)], server: at(1, 0) },
    // The push sends the whole store, so it overwrites the deposited value on the
    // server, and the store reads dirty. Nothing pushes it.
    deposit: { data: at(1, 7), dirty: true, requests: [PATCH(1, 0)], server: at(1, 0) },
    'update()': {
      data: at(3, 3),
      dirty: true,
      requests: [PATCH(1, 0)],
      server: at(1, 0),
    },
  },
  'pull in flight': {
    // The pull response is skipped, and the held push overwrites the other client's `w`
    edit: {
      data: at(2, 0),
      dirty: false,
      requests: ['GET', PATCH(2, 0)],
      server: at(2, 0),
    },
    'edit back to the baseline': {
      data: at(0, 9),
      dirty: false,
      requests: ['GET'],
      server: at(0, 9),
    },
    'revert()': { data: at(0, 9), dirty: false, requests: ['GET'], server: at(0, 9) },
    // The newer pull aborts the first
    pull: { data: at(0, 9), dirty: false, requests: ['GET', 'GET'], server: at(0, 9) },
    // The framework write changed the store mid-pull, so the pull response is skipped
    deposit: { data: at(0, 7), dirty: false, requests: ['GET'], server: at(0, 9) },
    'update()': { data: at(3, 3), dirty: false, requests: ['GET'], server: at(0, 9) },
  },
  'push failed': {
    edit: {
      data: at(2, 0),
      dirty: false,
      requests: [PATCH(1, 0), PATCH(2, 0)],
      server: at(2, 0),
    },
    'edit back to the baseline': {
      data: at(0, 0),
      dirty: false,
      requests: [PATCH(1, 0)],
      server: at(0, 0),
    },
    'revert()': {
      data: at(0, 0),
      dirty: false,
      requests: [PATCH(1, 0)],
      server: at(0, 0),
    },
    // The pull keeps the unsaved edit to `v` and applies the server's `w`
    pull: {
      data: at(1, 9),
      dirty: true,
      requests: [PATCH(1, 0), 'GET'],
      server: at(0, 9),
    },
    deposit: { data: at(1, 7), dirty: true, requests: [PATCH(1, 0)], server: at(0, 0) },
    'update()': {
      data: at(3, 3),
      dirty: false,
      requests: [PATCH(1, 0)],
      server: at(0, 0),
    },
  },
};

/**
 * Mounts an autosaving store over a server that holds its first request until
 * `release()` (when the state needs one in flight) or fails it (`push failed`).
 */
async function arrange(state: State) {
  const server = at(0, 0);
  const requests: string[] = [];
  const gate = Promise.withResolvers<void>();
  let hold = state === 'push in flight' || state === 'pull in flight';
  let fail = state === 'push failed';

  worker.use(
    http.patch('/api/s', async ({ request }) => {
      const body = (await request.json()) as Data;
      requests.push(`PATCH ${JSON.stringify(body)}`);
      if (hold) {
        hold = false;
        await gate.promise;
      }
      if (fail) {
        fail = false;
        return new HttpResponse(null, { status: 500 });
      }
      Object.assign(server, body);
      return HttpResponse.json({});
    }),
    http.get('/api/s', async () => {
      requests.push('GET');
      if (hold) {
        hold = false;
        await gate.promise;
      }
      return HttpResponse.json({ ...server });
    }),
  );

  const { app } = await mount(
    `<script type="application/json" data-rz-store="s: /api/s"
      data-rz-push="edit-[@s]|debounce-[10ms]: @s">{ "v": 0, "w": 0 }</script>`,
    { plugins: [sync] },
  );
  const s = app.stores.get('s') as Data;

  if (state === 'push in flight') {
    s.v = 1;
    await expect.poll(() => requests.length).toBe(1);
  } else if (state === 'pull in flight') {
    server.w = 9;
    void app.stores.pull('s');
    await expect.poll(() => requests.length).toBe(1);
  } else if (state === 'push failed') {
    s.v = 1;
    await expect.poll(() => app.stores.status('s')!.error).not.toBeNull();
  }

  return { harness: { app, s, server }, requests, release: () => gate.resolve() };
}

/** Waits past the autosave debounce until the store has nothing in flight. */
async function settle(app: RouseApp) {
  await delay(50);
  await expect.poll(() => app.stores.status('s')!.syncing).toBe(false);
  await delay(50);
  await expect.poll(() => app.stores.status('s')!.syncing).toBe(false);
}

describe.each(STATES)('sync store, %s', (state) => {
  it.each(Object.keys(OPERATIONS) as Operation[])('%s', async (operation) => {
    const { harness, requests, release } = await arrange(state);
    const { app, s, server } = harness;

    OPERATIONS[operation](harness);
    release();
    await settle(app);

    const expected = EXPECTED[state][operation];
    expect({ ...s }).toEqual(expected.data);
    expect(app.stores.isDirty('s')).toBe(expected.dirty);
    expect(requests).toEqual(expected.requests);
    expect(server).toEqual(expected.server);
  });
});
