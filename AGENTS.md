# AGENTS.md

Guidance for coding agents working in this repository.

## Commands

```bash
pnpm run build    # Type-check, check, then build dist/ with vp pack (ESM, standard + minified)
pnpm run check    # vp check: oxfmt + oxlint (type-aware), config in vite.config.ts
pnpm run format   # vp fmt
pnpm run types    # Type-check src/ and tests/ (including tests/e2e/) with tsc --noEmit
pnpm run test     # vp test: unit (Node) and browser (Chromium) projects
pnpm run e2e      # Build dist/, then run the Playwright specs in Chromium, Firefox, and WebKit
```

## Testing

Three layers. Put a test in the cheapest one that can observe the behavior.

| Layer | Location | Runs against | Covers |
| --- | --- | --- | --- |
| Unit | `tests/unit/` | Source, in Node | Pure modules: parsers, paths, state, timing, reactivity, payloads |
| Browser | `tests/browser/` | Source, in Chromium (Vitest browser mode), network mocked with MSW | Directives, scopes, stores, requests, lifecycle events |
| End-to-end | `tests/e2e/` | `dist/`, in three browsers, against `tests/e2e/server.ts` | The shipped builds, page navigation, a real server and event stream |

- **Browser tests mount through `mount()`** (`tests/browser/helpers/mount.ts`), which waits for `rz:app:ready` and unmounts after each test. Mock each request with `worker.use(...)`. An unmocked request under `/api/` fails the test.
- **Navigation belongs in `tests/e2e/`.** `Rouse-Redirect` and followed redirects unload the page, which in browser mode is the test runner's frame.
- **The e2e server keeps state** between requests. Specs run on one worker, and a spec that reads state back resets it first with `POST /api/reset`. Name routes for what they do, not for the spec that uses them.
- **Record a known bug as `it.fails`** with a comment on the cause. It passes while the bug exists and fails once it's fixed: switch it to `it` then.
- **Report what you ran.** `pnpm run test` for any source change; add `pnpm run e2e` when the change touches the build, navigation, or the SSE transport. Don't claim "tests pass" for a layer you didn't run.
- `../playground` is the maintainer's manual smoke harness, not part of the suite.

## What Rouse is

A directive-driven reactivity layer for server-rendered HTML, shipped as one ESM library. The server renders the page; `data-rz-*` attributes wire it up:

- **Scopes** (`rz-scope`) attach a setup function to a DOM region and expose its state and methods to the directives inside.
- **Stores** (`<script data-rz-store>`, `app.store()`) are named, app-wide state. With the sync plugin they sync with a server endpoint (push/pull).
- **Directives** bind state to the DOM (`rz-text`, `rz-model`, `rz-render`, …), handle events (`rz-on`), and make requests (`rz-fetch`), routing responses into the DOM (`rz-place`) or stores (`rz-deposit`).
- **`RouseApp`** (`rouse(config)`) owns one root element; `start()` scans it, `destroy()` ends it.
- **Plugins** (`rouse({ plugins: [sync, sse] })`) add store sync and server-sent events per app. Core ships neither.

Directives are authored as `data-rz-<slug>` and named `rz-<slug>` everywhere else (`DirectiveSlug`, diagnostic labels, and the file of a directive that has one); `core/elements.ts` is the only place the prefix is spelled.

## Layout

**A module's contract is in a header comment at the top of the file that owns it. Read it before changing the file** — it holds the rules that fail silently and the decisions not to reverse.

- **`src/app.ts`** (`RouseApp`) and **`src/store.ts`** (stores, `rz-store`, and the hooks sync attaches to) — compose the layers below.
- **`src/plugin-api.ts`** — the private contract with plugins: `CoreApi`, version check, install, and dev-build stubs. **`src/core/plugins.ts`** names what each plugin owns, for missing-plugin diagnostics.
- **`src/core/`** — the bottom layer, with no runtime imports from the layers above (lint-enforced). Element helpers and directive attribute access (`elements.ts`), parsers (`parser.ts`), diagnostics, constants, timing. State addressing is split by dependency weight: `path.ts` (dot paths) → `state.ts` (`clone`, `patchState`; a leaf) → `resolve.ts` (`@store` / `~item` / scope resolution).
- **`src/dom/`** — scope lifecycle (`scope.ts`), binding, ownership, and the app-root registry (`binder.ts`, `getApp`), scan passes (`observer.ts`), trigger sources and `app.on` (`events.ts`), key modifiers (`modifiers.ts`), rendering (`renderer.ts`), payload routing, placement.
- **`src/net/`** — `request()` and interceptors (`request.ts`), `rz-request` and `rz-headers` reading (`config.ts`), the fetch engine (`fetch-engine.ts`), the request lifecycle (`lifecycle.ts`), `rz-send` payload collection (`send.ts`), payloads.
- **`src/directives/`** — core's bound and mounted directives: `BOUND_DIRECTIVES` and `MOUNTED_DIRECTIVES` in `index.ts`, a file per directive with logic of its own, and the one-value writers in `writers.ts`. Layout rules in the header of `index.ts`.
- **`src/reactivity/`** — thin wrappers around alien-signals.
- **`src/plugins/`** — one directory per plugin (`sync/`, `sse/`), each its own build entry. A plugin imports only the stateless core helpers the lint allow-list names (`vite.config.ts`) and reaches everything else through `CoreApi`; a stateful module bundled into a plugin would run twice. Contract in the header of `src/plugin-api.ts`.
- **`src/types.ts`** — shared interfaces.

Four directive groups, each with one registration mechanism:

- **Bound** (`BoundDirective`, `{ slug, bind }`): binds state per segment, in a scope, a render item, or globally. Listed in `BOUND_DIRECTIVES`.
- **Mounted** (`MountedDirective`, `{ slug, mount }`): acts on its `[trigger]: [subject]` pairs without binding state. The app owns it, not a scope, so it mounts even in a scope whose setup failed, and stays mounted when its element moves to another scope. Listed in `MOUNTED_DIRECTIVES`, or added by a plugin through `app._addMountedDirective`. Core parses the pairs and keeps the mount record.
- **Structural** (`rz-store`, `rz-scope`): fixed steps in `dom/observer.ts`, since every other directive resolves against them.
- **Config**: a `read<Slug>` function in the module that reads it, with no registration. `DIRECTIVE_SLUGS` (`core/constants.ts`) is grouped by kind and says where each group lives.

**[docs/index.md](docs/index.md)** is the user-facing reference for developers and coding agents: one page covering syntax, the trigger grammar, events, and silent pitfalls. A change to user-visible behavior updates it. Write it as an approachable developer guide:

- Introduce what a feature is for and how to use it before edge cases and constraints.
- Use natural prose with varied sentence length, not clipped spec fragments. Em-dashes are fine.
- Join related points into paragraphs that follow cause, sequence, or contrast. Don't split them into one bullet or one short paragraph each.
- Don't let prose pile into a wall of text. After two or three paragraphs, rest the eye with a subheading, a code example, a list, or a table. Choose the one that helps the reader with what comes next, not one added for decoration.
- Use a bullet list for parallel items a reader scans or compares.
- Keep a reference list in one table, with each row's caveats in its cells. Put only the long notes below it.
- Group edge cases under subheadings. Add a bold lead-in only where a reader would jump straight to that paragraph.
- Explain why a rule exists when that helps a developer predict behavior.
- Keep every guarantee, type, and failure mode. An easier read is no less precise.
- Include a detail only if it changes what a reader writes, what their code can rely on, or how they find a problem Rouse won't report. Say that a mistake warns or throws, not how often it warns or which error class comes back.
- Don't use `→`; the docs font has no glyph for it. Write chains with `->`.

## Design rules

Apply these before adding or moving a config key, a directive, or a syntactic device.

1. **One home per key, and the home is whatever the key describes.** Ask what it configures, not where it's convenient to write. A second spelling is rejected with a warning pointing at the home, never left working. Each syntactic device has one job (`@` addresses a store, `~` the render item).
2. **Delete the question rather than answer it.** A rule written to manage a collision between two mechanisms is a smell; first check whether one mechanism can go. Prescribe a value only where Rouse owns both ends of the exchange (push's verb and body, yes; a fetch's encoding, no: declare it). Don't offer a knob that can't change an outcome.
3. **Fail as early as the mechanism allows:** compile error, then init warning, then request-time warning, never silence. Start allow-lists narrow; adding a key later is non-breaking, removing one isn't.
4. **The server owns the truth about the server.** Client config is a guess about an endpoint; a response header (`Rouse-Place`, `Rouse-Deposit`, `Rouse-Trigger`) is the answer for one response and wins.

Where they meet: rule 2 goes before rule 4 (check whether a question needs an authority before naming one). Keep a default only if someone who knows HTML and HTTP but not Rouse would predict it, and require a value only when that removes a branch, fallback, or opt-out. Warn about ambiguity, not history, and never on markup whose intent is obvious. Break a rule only by changing it explicitly; an unstated exception is a second spelling.

## Conventions

### Diagnostics

The header of `src/core/diagnostics.ts` has the bare `err` sites and the message style.

- **Every `warn()` / `err()` sits inside `if (__DEV__)`**, and so does diagnostic-only state (latches, counters, message values). Use `__DEV__ ? x : y` for a value in expression position. A bare call ships its message in the min build.
- **Gate authoring diagnostics; never gate a failure that can first occur in production.** If the same markup could fail for one user and not another, the report ships.
- **Throws are never gated or labeled.** Route them through `fail()` (`core/diagnostics.ts`).
- **`warn`/`err`/`fail` prepend `[Rouse]`.** Directive-facing messages start with an `rz-<slug>:` label and a lowercase word; shared internals stay unlabeled. `el` follows the message, before any caught error.

### Comments and JSDoc

- **Local comments only for a non-obvious *why*.** Never narrate the code or record history; that goes in the commit message.
- **Module headers are plain `/* */` blocks before the imports**, at most ~30 lines, holding only rules the code can't show. Never `/** */`, which ships in `rouse.d.ts`.
- **Tag `@internal`** on a non-`private` member of a public class that exists only for other modules; the underscore alone doesn't strip it from `rouse.d.ts`. A tagged member must not appear in a public signature.
- **JSDoc formatting and voice.** Use single-line `/** ... */` when a summary fits on one line without tags, and third-person indicative (`Returns…`, `Checks…`) for function/method summaries. Keep internal JSDoc to one to three lines.
- **Public-API JSDoc** (`RouseApp`, `rouse`, exported reactivity helpers) is written for a reader in an editor tooltip: avoid Rouse-internal vocabulary if possible (standard engineering terms are fine), no em dashes.

### Changelog

- **Section order and grouping.** Order sections `Added`, `Changed`, `Removed`, `Fixed`. Put `**Breaking:**` entries at the top of `Changed` and `Removed`, before non-breaking entries.
- **Top-level entries start with an imperative verb** ("Add…", "Stop…", "Fix…", "Remove…"), including after `**Breaking:**`.
- **Keep entries to one or two crisp sentences.** State what changed and the user-visible effect or replacement (`Use … instead`), without restating implementation details or stacking parentheticals.
- **Skip diagnostic-only changes** (error wording, suppressed cascading warnings). List behavior and API changes only.

### Naming and layout

- **`cleanup` vs `teardown`.** A `cleanup` is one undo unit (or a `cleanups` array); a `teardown` is the hook that runs them. Per-element registries are `elementCleanups`.
- **Loops:** `for...of` when the body has control flow, `await`, or `yield` (converting the interceptor chains or array iterators to `forEach` breaks them silently); `forEach` for a single unconditional call; `map`/`flatMap` to build an array, never push from a loop. Point-free `forEach(fn)` only for standalone one-parameter functions.
- **Closed vocabularies live in `core/constants.ts`** as array + type + guard (`HTTP_METHODS` / `HttpMethod` / `isHttpMethod`). A guard normalizes case only when the vocabulary has one canonical case, and its consumers then normalize their output too.

### Parsing and config

- **`parseDirectiveValue` yields `[key, string | null]`**: bare key → `null`, `key: ''` → `''`, dangling colon → warns and skips. Flag-style consumers coalesce with `?? ''`; consumers where "no value" matters branch on `null`. Decide which camp a new consumer is in.
- **Config directive values are literal text**, with objects as inline JSON through `safeJSONParse`. `@` and `~` address state, never a payload; dynamic values belong in a scope, a store, or an interceptor. `rz-send` is the exception: its value is a list of data sources.

### Coordinated changes

Each spans files and breaks quietly if done partially.

- **Adding a directive** — see the header of `src/directives/index.ts`.
- **Adding a request-config key** — the field on `BaseRequestConfig` (both paths) or `FetchConfig` (fetch only), plus an entry in `readRequest`'s `KEYS` (`net/config.ts`) if it should be reachable from HTML. A store-only key goes on `SyncPolicy` (`plugins/sync/types.ts`) with a read in `StoreSync#request`.
- **Adding an interceptor phase** — extend `InterceptorPhase` (`types.ts`), add its `Set` to `RouseApp._interceptors` and initialize it, add an `app.interceptor()` overload, and add the execution site in `request()`.
- **Adding a lifecycle event** — extend the `LifecycleEvent` union, add the `LifecycleEventMap` entry, and add a detail type, sharing fields through a `Base*` interface. A new request family also needs a `RequestLifecycleOptions` member; see the header of `src/net/lifecycle.ts`. Then list the event in `docs/index.md`.
- **Adding a trigger source** — see the header of `src/dom/events.ts`.
- **Adding a plugin-owned name** (directive, trigger, store namespace, `app.stores` method) — register it in the plugin's `install`, and add it to the matching table in `core/plugins.ts` (or `SYNC_METHODS` in `core/constants.ts`) so an app without the plugin warns. A core function the plugin needs goes on `CoreApi`.

### Project posture

- **Pre-release.** Getting the API right outranks shipping. Breaking changes ship without a deprecation cycle; clean breaks beat compatibility shims. Propose additions and removals on their merits.
- **Config is read-only after construction.** The `readonly` modifier is the only enforcement; don't add runtime freezing.
