# Rouse

> Rouse (`rousejs` on [npm](https://www.npmjs.com/package/rousejs)) is a directive-driven reactivity and state-sync layer for server-rendered HTML. The server sends the markup; `data-rz-*` attributes bind it to reactive state, events, and network requests. Logic lives in plain JavaScript scopes and stores, never in attribute expressions. Rouse is pre-release. Source: [github.com/dehkr/rouse](https://github.com/dehkr/rouse).

## Setup

A Rouse app owns one region of your page—usually the whole document. Setting one up takes three steps: create the app, register what your markup and requests will need, then start it. `start()` scans the app region and binds every directive it finds.

```js
import { rouse } from 'rousejs';

// 1. Create the app
const app = rouse({
  baseUrl: '/api',
  headers: { 'X-Tenant': '42' },
});

// 2. Register everything before the first scan
app.scope('counter', () => { /* ... */ }); // Scopes define the API inside an element
app.store('prefs', { theme: 'dark' }); // Stores provide app-wide state
app.interceptor('request', addAuth); // Interceptors hook requests, responses, and errors
app.on('rz:fetch:error', showToast); // Listeners hear events from the whole app

// 3. Scan the root and bind directives
app.start();
```

A few lifecycle behaviors to keep in mind:

- **Registration isn't retroactive:** A scope or store registered after `start()` applies only to DOM scanned afterward. A late interceptor or listener misses requests and events that already happened, such as a request from a `ready` trigger.
- **Declarative stores wait for `start()`:** A `<script data-rz-store>` store doesn't exist until then.
- **New markup is picked up:** After the first scan, Rouse watches for added and removed nodes, so HTML you insert later is bound for you.
- **Moving a node keeps it alive:** A node moved within the app isn't torn down. Scopes keep their state, `ready` triggers don't fire again, and bindings follow the scope the node lands in.
- **`destroy()` is terminal:** It tears down scopes and bindings, removes `app.on` listeners, and aborts in-flight requests. A destroyed app can't start again.

### Install

Rouse ships as ES modules only, in two builds: a development build that logs `[Rouse]` warnings about authoring mistakes, and a minified production build. Install it with `npm install rousejs`, or import it from a CDN in a `<script type="module">`.

**From npm**, `rousejs` resolves to the minified build. A bundler that sets the `development` condition picks the development build instead—Vite does this in dev, and esbuild needs `--conditions=development`. `rousejs/sync` and `rousejs/sse` resolve the same way.

**From a CDN**, you choose the files: `dist/rouse.js` (development) or `dist/rouse.min.js` (production), with `dist/sync[.min].js` and `dist/sse[.min].js` beside them. Pin one exact version in every URL, and load core and its plugins from the same version and build. An import map keeps those URLs in one place:

```html
<script type="importmap">
  {
    "imports": {
      "rousejs": "https://cdn.jsdelivr.net/npm/rousejs@0.18.0/dist/rouse.min.js",
      "rousejs/sync": "https://cdn.jsdelivr.net/npm/rousejs@0.18.0/dist/sync.min.js"
    }
  }
</script>
<script type="module">
  import { rouse } from 'rousejs';
  import { sync } from 'rousejs/sync';
  rouse({ plugins: [sync] }).start();
</script>
```

For Subresource Integrity, use the import map's `integrity` field. A `<script integrity>` attribute covers only that script, not the modules it imports.

### Plugins

Store sync and server-sent events are packaged as opt-in plugins. Core never loads them automatically—you pass them explicitly into `rouse({ plugins: [...] })` for each app instance that needs them.

| Plugin | Import | Adds |
| --- | --- | --- |
| `sync` | `import { sync } from 'rousejs/sync'` | `rz-push`, `rz-pull`, `@store::status`, a store endpoint and request options (`app.store()` config, `data-rz-store="name: /url"`, `rz-headers` and `rz-request` on a store script), and `app.stores` `status`, `isDirty`, `baseline`, `config`, `push`, `pull`, `revert`, `commit` |
| `sse` | `import { sse } from 'rousejs/sse'` | `rz-sse`, `rz-close`, the `sse-[name]` trigger, `app.sse()` |

- **Each app installs its own:** A plugin passed to one app adds nothing to another on the same page.
- **Versions must match:** A plugin from a different version than core makes `rouse()` throw before the app claims its root.
- **Markup does nothing without its plugin:** The development build warns once per element (`::status` once per app), and calling the plugin's `app.stores` methods or `app.sse()` throws an install hint. The production build doesn't warn. Its methods don't exist there, so calling one throws a plain `TypeError`.
- **Types follow the import:** In TypeScript, the plugin's options and methods don't exist until its module is imported.

### Config options

Options passed to `rouse()` are optional and become read-only once the app is created:

| Config key | Default | Meaning |
| --- | --- | --- |
| `root` | `document.documentElement` | Element or selector the app owns |
| `baseUrl` | `''` | Base for relative URLs in `rz-fetch`, `app.fetch`, and the plugins' sync and stream URLs |
| `headers` | `{}` | Sent with every fetch, push, and pull; a `null` value removes a header |
| `credentials` | browser's (`same-origin`) | `fetch` `credentials` for every fetch, push, and pull |
| `timeout` | `0` (none) | Aborts a fetch, push, or pull after this many ms; a per-request `timeout` overrides it |
| `wake` | `ready` | Default scope activation; `rz-wake` overrides it per scope |
| `plugins` | `[]` | Plugins to install; see [Plugins](#plugins) |

- **`baseUrl` acts like a directory, not a string prefix:** With `baseUrl: '/api'`, `users` requests `/api/users`, but a leading slash replaces the base path, so `/users` requests `/users`. A full `http(s)` URL ignores the base.
- **Streams are separate:** `headers`, `credentials`, and `timeout` don't apply to `rz-sse` or `app.sse()`; see [Server-sent events](#server-sent-events).

## Syntax

Rouse markup is plain HTML. Directives are ordinary `data-*` attributes with an `rz-` prefix, so any server template that can write an attribute can write Rouse.

A directive's value *names* something—a piece of state, a method, a trigger—and never computes it. Logic stays in JavaScript, where you can test and type it.

```html
<div data-rz-scope="profile">
  <!-- Bare path: a key on the nearest scope -->
  <h2 data-rz-text="user.name"></h2>
  <!-- @store.path: a field in a store; @store::status: its read-only sync status -->
  <span data-rz-text="@cart.count" data-rz-class="busy: @cart::status.syncing"></span>
  <!-- Pairs: comma-space between them, colon-space inside each -->
  <a data-rz-attr="href: profileUrl, aria-current: isCurrent">Profile</a>
  <ul>
    <template data-rz-render="@cart.items">
      <!-- ~item.field: a field on the current rz-render item -->
      <li data-rz-text="~item.title"></li>
    </template>
  </ul>
</div>
```

### Writing directive values

- **The prefix is required:** Write `data-rz-on` or `data-rz-scope`. These docs shorten the names to `rz-on` and `rz-scope`, but an attribute spelled that way is ignored.
- **Values are literal text:** There are no expressions, interpolation, or call arguments. Writing `save(1)` looks up a literal key named `"save(1)"` and matches nothing. Instead, define a getter or method in JavaScript and reference it by name.
- **Pass parameters via `data-*` attributes:** When a handler or scope needs a value from the markup, use an ordinary attribute such as `data-id="7"`. A handler reads it with `el.dataset` from the element carrying the directive. A scope setup reads it with `host.dataset` from the `rz-scope` element.

Many directives accept a list of `key: value` pairs, and the separators are strict:

- **The space matters:** Pairs split on a comma plus whitespace (`, `). A key splits from its value on a colon plus whitespace (`: `).
- **Quote text that contains a separator:** In `data-rz-style="'color: red': hasError"`, the quotes keep the CSS declaration in one piece. Separators inside brackets, as in inline JSON, need no quotes.
- **Selector lists are the exception:** `rz-disable` and `rz-indicator` each take the whole value as one selector list, so `data-rz-disable="#e1, #e2"` works as written.

### Addressing

A bare path reads from the nearest scope. Add a prefix to look elsewhere: `@` for a store, or `~` for the item being rendered. Paths use dot notation, for arrays too: `user.name`, `@names.list.0`. Bracket syntax isn't supported, so write `list.0`, not `list[0]`.

| Form | Resolves to | Example |
| --- | --- | --- |
| Bare path | A key on the nearest enclosing `data-rz-scope` | `count`, `user.name` |
| `@name` | A store | `@cart` |
| `@name.path` | A field in a store | `@cart.items` |
| `@name::status` *sync* | The store's read-only sync status | `@cart::status.syncing` |
| `~item` | The current `rz-render` item | `~item` |
| `~item.path` | A field on the current item | `~item.title` |
| `~item::index`, `~item::position` | The item's zero-based and one-based position | `~item::position` |

## Directives

Directives are how server-rendered HTML declares its behavior. Each one does a single job—bind state to the DOM, handle an event, make a request, or route its response—and an element combines several rather than relying on one that does everything.

A todo form shows how they fit together. It submits without a page load, and each behavior is its own attribute:

```html
<!--
The todos scope activates on the first hover or focus inside the section.
The button starts disabled, so nothing submits until the scope binds isEmpty.
On submit, POST the form's fields to its action (/todos) and append the returned
HTML to #todo-list. The fieldset is disabled while the request runs.
-->
<section data-rz-scope="todos" data-rz-wake="interact">
  <form
    action="/todos"
    method="post"
    data-rz-fetch="submit"
    data-rz-place="beforeend: #todo-list"
    data-rz-disable="#todo-fields"
  >
    <fieldset id="todo-fields">
      <!-- todos exposes title and isEmpty -->
      <input name="title" data-rz-model="title">
      <button disabled data-rz-attr="disabled: isEmpty">Add</button>
    </fieldset>
  </form>
  <ul id="todo-list"></ul>
</section>
```

### All directives

Every directive, its job, and a typical value. Those marked *sync* or *sse* need that [plugin](#plugins).

| Directive | What it does | Example |
| --- | --- | --- |
| `rz-scope` | Binds a registered scope to a region. An empty value starts an anonymous scope with no state, so bare paths inside it don't reach an outer scope | `data-rz-scope="search"` |
| `rz-wake` | Defers scope activation until **all** listed triggers fire | `data-rz-wake="intersect timeout-[2s]"` |
| `rz-text` | Writes state as text | `data-rz-text="@user.name"` |
| `rz-html` | Writes state as HTML. Unsanitized: don't bind user input to it | `data-rz-html="previewHtml"` |
| `rz-attr` | Sets attributes. `false` or `null` removes one, `true` sets it empty, and `aria-*` booleans write `"true"` or `"false"`. For `class` and `style`, use `rz-class` and `rz-style` | `data-rz-attr="href: profileUrl, aria-expanded: open"` |
| `rz-prop` | Sets DOM properties, keeping the value's type | `data-rz-prop="checked: done, items: @cart.items"` |
| `rz-class` | Toggles the classes on the left by the state on the right. A path on its own writes a class string or `{ class: bool }` object | `data-rz-class="active selected: isChosen"`, `data-rz-class="themeClass"` |
| `rz-style` | Toggles a quoted declaration or sets one property. A path on its own writes a declaration string or object | `data-rz-style="'color: red; font-weight: bold': hasError, background: @theme.color"` |
| `rz-model` | Two-way binds a form control or `contenteditable`. See below for value types and default triggers | `data-rz-model="query"`, `data-rz-model="value-changed: @names.list.0"` |
| `rz-on` | Calls a method on the scope, a store, or `~item` when a trigger fires | `data-rz-on="click: save, submit: @cart.checkout"` |
| `rz-render` | On a `<template>`, or a `<defs>` inside `<svg>`: renders an array (per item), number (n copies), object (once), or boolean (if). See [Render](#render) | `<template data-rz-render="@todos.items">`, `<defs data-rz-render="routes">` |
| `rz-key` | Gives list items a stable identity. Add it when a list reorders or refetches | `data-rz-key="id"` |
| `rz-fetch` | Sends a request on a trigger. The value is `[METHOD] URL`, and either part is optional. See below | `data-rz-fetch="click: POST /todos"` |
| `rz-send` | Chooses a fetch's payload: scope paths, `@store` or `@store.field`, `~item` or `~item.field`, inline JSON, and `selector: <css>` | `data-rz-send='query, @filters, {"page": 2}'` |
| `rz-headers` | Sets headers for a fetch, or on a store script for its sync. `null` removes one | `data-rz-headers="X-Tenant: 42"` |
| `rz-request` | Sets options for a fetch, or on a store script for its sync: `timeout`, `abort-key`, `credentials`, `keepalive`, `redirect`, `cache` | `data-rz-request="timeout: 5s, keepalive"` |
| `rz-indicator` | Names the elements that get the `rouse-request` class while in flight. Default: the triggering element. `null` means none | `data-rz-indicator="#spinner"` |
| `rz-disable` | Disables elements while in flight. An empty value means this element. A `<form>` can't be disabled, so name its `<fieldset>` | `data-rz-disable` |
| `rz-place` | Places an HTML response: `position: selector`, a selector, a position, or `null` for nowhere. Default: this element's `innerHTML` | `data-rz-place="beforeend: #log"` |
| `rz-deposit` | Merges a JSON response into whole stores as a JSON Merge Patch | `data-rz-deposit="@results"` |
| `rz-store` | On `<script type="application/json">`: declares a store. Its optional endpoint needs the sync plugin | `data-rz-store="cart: /api/cart"` |
| `rz-push` *sync* | Sends the whole store (`PATCH`, JSON Merge Patch body) | `data-rz-push="click: @cart"` |
| `rz-pull` *sync* | Refreshes the whole store (`GET`) | `data-rz-pull="ready interval-[30s]: @cart"` |
| `rz-sse` *sse* | Opens an `EventSource`. One stream per element | `data-rz-sse="ready: /events"` |
| `rz-close` *sse* | Closes that element's stream when **any** listed trigger fires | `data-rz-close="sse-[done]"` |

**`rz-model` values and triggers.** A checkbox gives a boolean, a `<select multiple>` gives an array, and `number` and `range` inputs give a number (`undefined` when empty). The default trigger is chosen when the element binds:

- Checkboxes, radios, and selects use `change`.
- Other inputs, textareas, and `contenteditable` use `input`.
- Custom elements have no default. They bind `.value`, and you name the trigger, as in `value-changed: @names.list.0`.

**`rz-fetch` URL and method.** Without a URL, the request uses the element's `href` or `action`, or a button's `formaction`, so `submit: PUT` keeps the form's `action`. Method precedence: button `formmethod` -> `rz-fetch` value -> form `method` -> `GET`. No other directive sets it.

## Trigger grammar

Rouse doesn't guess when something should happen. Every event-driven directive spells out its triggers, and one grammar covers all of them: DOM events, timers, viewport and media changes, store edits, and server events. Whatever the source, it reads `when: what`. The one exception is `rz-model`, which infers its trigger from the element type, since the type decides when a value changes.

`rz-on`, `rz-fetch`, `rz-push`, `rz-pull`, `rz-sse`, and `rz-model` take the grammar.

```html
<!-- Call save on click -->
<button data-rz-on="click: save">Save</button>

<!-- Call search 300 ms after typing stops; a | starts the modifiers -->
<input data-rz-on="input|debounce-[300ms]: search">

<!-- Two pairs: Escape anywhere clears; Ctrl+Enter submits -->
<input data-rz-on="keydown|window.key-[escape]: clear, keydown|ctrl.key-[enter]: submit">

<!-- Two triggers sharing one subject: either fires it -->
<a href="/panel" data-rz-on="pointerover focusin: preload">Panel</a>
```

### Writing triggers

Each value is a list of `triggers: subject` pairs. The triggers say when, and the subject says what happens: a method for `rz-on`, a request for `rz-fetch`, a stream URL for `rz-sse`, a store for `rz-push` and `rz-pull`, or a state path for `rz-model`. The rules below cover how to write them.

- **Pairs and shared subjects:** A comma and a space separate pairs. Within a pair, space-separated triggers share the subject after the colon, so `data-rz-on="pointerover focusin: preload"` fires on either.
- **Modifiers:** One `|` separates the event from its dot-separated modifiers, as in `click|once.prevent` or `input|debounce-[300ms]: search`.
- **Arguments:** A bracketed argument follows `-[` on a modifier (`debounce-[300ms]`, `key-[enter]`) or a trigger name (`timeout-[5s]`, `media-[(min-width: 640px)]`). Each takes one argument, and commas inside the brackets are literal data.
- **Any event name:** A trigger can be any DOM or custom event, including Rouse's lifecycle events (`data-rz-on="rz:fetch:success: stamp"`) and an event a server sends with `Rouse-Trigger`. Colons inside event names are safe because only a colon followed by whitespace (`: `) terminates the trigger.
- **Any trigger, any directive:** Every trigger works on every directive that takes the grammar, as in `data-rz-fetch="edit-[@filters]|debounce-[400ms]: /search"`.
- **No colon means triggers only:** On `rz-on` and the network directives, a value without a colon has no subject. `data-rz-fetch="click"` takes its URL from `href` or `action`.
- **Trigger-only directives:** `rz-wake` and `rz-close` take a space-separated list of triggers with no subject—including a comma there logs a warning.
- **Malformed triggers are skipped:** A second `|` (`click|a|b`), an empty segment (`click||once`), or a leading `|` warns and skips the trigger. An unknown modifier warns, and an argument on an event that takes none is ignored.

### Links and forms

A trigger on a link's `click` or a form's `submit` runs alongside the browser's own navigation, so Rouse has to decide who cancels it.

- **Network directives cancel it:** A trigger on `rz-fetch`, `rz-push`, `rz-pull`, or `rz-sse` cancels the navigation, since its request takes the navigation's place.
- **Everything else needs `prevent`:** Any other trigger, `app.on` included, cancels only with `prevent`, as in `data-rz-on="click|prevent: open"`.
- **Listening elsewhere cancels nothing by default:** A trigger on `outside`, `window`, `document`, or `root` hears other elements' events, so it doesn't cancel this element's navigation.
- **Modified link clicks stay with the browser:** Ctrl, Cmd, Shift, or Alt held on a link click (new tab, new window, or download) goes to the browser whenever a trigger on that link cancels its navigation, by default or with `prevent`. Name a modifier to handle the click yourself, as in `click|ctrl`.

### Modifiers

Modifiers follow the `|` and chain with dots. They filter a trigger, time it, or change where it listens.

| Modifier | Effect | Example |
| --- | --- | --- |
| `once` | Removes the trigger after the first fire that passes the filters | `click\|once` |
| `prevent` | Calls `preventDefault()` | `submit\|prevent` |
| `stop` | Calls `stopPropagation()` | `click\|stop` |
| `stop-immediate` | Calls `stopImmediatePropagation()` | `click\|stop-immediate` |
| `capture` | Listens in the capture phase | `focus\|capture` |
| `passive` | Adds a passive listener | `scroll\|passive` |
| `self` | Fires only when the element itself is the target | `click\|self` |
| `outside` | Fires only for events from outside the element (listens on `document`) | `click\|outside` |
| `window` | Listens on `window`. Filters still apply to the element | `resize\|window` |
| `document` | Listens on `document` | `visibilitychange\|document` |
| `root` | Listens on `app.root` | `rz:fetch:success\|root` |
| `debounce`, `debounce-[wait]` | Fires after events stop for `wait` (default 300 ms). Fires on the trailing edge by default | `input\|debounce-[300ms]` |
| `throttle`, `throttle-[wait]` | Fires at most once per `wait` (default 150 ms). Fires on both edges by default | `scroll\|throttle-[100]` |
| `leading` | Fires on the leading edge. Naming it replaces the timing's default edges, so `click\|throttle.leading` fires on the leading edge only | `click\|throttle.leading` |
| `trailing` | Fires on the trailing edge. Naming it replaces the default edges too, so add both for both | `click\|debounce.leading.trailing` |
| `key-[key]` | Matches a `KeyboardEvent.key` in lowercase (`key-[arrowup]`, `key-[/]`), and can repeat. Use `key-[space]` for the spacebar. A literal `[`, `(`, `{`, `"`, or `'` can't be written, and an unbalanced one swallows the rest of the value | `keydown\|key-[enter]` |
| `ctrl`, `alt`, `shift`, `meta` | Require that key held. On a keyboard event, one alone matches nothing. On a mouse event, it filters | `keydown\|ctrl.key-[s]` |
| `loose` | Allows held keys the trigger didn't name | `keydown\|key-[enter].loose` |

**Durations.** A `wait` or a source's `delay` is milliseconds (`300`) or a number with a unit: `ms`, `s`, or `m`. An unreadable `debounce` or `throttle` wait (`debounce-[3oo]`) warns and uses the default.

**Exact key matching.** Once a trigger names a key or a held flag, matching is exact: `keydown|key-[enter]` ignores Shift+Enter, so write `keydown|shift.key-[enter]` for that. A bare `keydown` sees every key.

**Holding a modifier key.** Modifier keys don't auto-repeat on macOS. For "while held", pair `keydown|key-[alt]` with `keyup|key-[alt]`.

### Trigger sources

In addition to DOM events, Rouse provides built-in reactive and lifecycle trigger sources:

| Source | Fires | Example |
| --- | --- | --- |
| `ready` | Once the app is up, or immediately for anything bound later | `ready: @cart` |
| `wake` | When the enclosing scope activates (see `rz-wake`), and again on each reconnect. Requires an enclosing scope | `wake: /panel` |
| `timeout-[delay]` | Once, after `delay` | `timeout-[5s]` |
| `interval-[delay]` | Every `delay` | `interval-[30s]` |
| `media-[query]` | When the media query matches, now or later | `media-[(min-width: 640px)]` |
| `intersect`, `intersect-[ratio]` | Each time the element enters the viewport with at least `ratio` visible (0 to 1, default 0) | `intersect-[0.5]\|once` |
| `interact` | On each `pointerover` or `focusin` on the element. Add `once` for the first only | `interact\|once` |
| `idle` | Once, when the browser is idle | `idle` |
| `page-visible`, `page-hidden` | Each time the page is shown or hidden (tab switch, minimize). Neither fires at start, so pair with `ready` | `ready page-visible: @feed` |
| `edit-[@store]`, `edit-[@store.key]` | Once for all the writes in a tick, when your code (handlers, effects, timers) or `rz-model` edits the store, or that top-level key. Sync responses, deposits, `update()`, and `revert()` don't count. To follow every change, use `effect` | `edit-[@cart]\|debounce-[500ms]` |
| `sse-[name]` *sse* | On a server-sent event named `name` from this element's stream or its descendants'. Use `sse-[message]` for unnamed messages | `sse-[done]`, `sse-[tick]\|root` |

When using a built-in trigger source, only `once`, timing modifiers (`debounce`, `throttle`, `leading`, `trailing`), and the source's own bracketed argument apply (`sse-[…]` also supports `root`); other modifiers are ignored without a warning.

## Reactivity

Rouse updates the page by tracking what each binding reads, not by re-rendering. Every binding is an effect: it re-runs when a value it read changes, and only then. Stores are reactive already. Scope state is reactive only when the setup builds it from these functions, exported from `rousejs`.

```js
import { batch, computed, effect, reactive, signal } from 'rousejs';

// count() reads, count(1) writes
const count = signal(0);   

// deep proxy; mutate in place
const form = reactive({ name: '', tags: [] });

// cached; label() reads
const label = computed(() => `${form.name} (${count()})`); 

// runs now and after each change
const stop = effect(() => console.log(label()));

// tracks only form.name: count() inside the second function isn't tracked
effect(
  () => form.name,
  (name) => document.title = `${name} (${count()})`,
);

// the effect runs once, after both writes
const text = batch(() => {                                
  form.name = 'Ada';
  count(2);
  return label(); // reads are current: text is 'Ada (2)'
});
```

- Writing the value a signal or key already holds triggers nothing.
- Writes are synchronous: the DOM reflects state right after a write, so a handler can write and then query an element `rz-render` just added. Inside `batch(fn)`, the DOM updates when the outermost `batch()` returns. Store operations (sync responses, deposits, `update()`, `revert()`) each update bindings once. If `fn` throws, effects still run for the earlier writes, and the error propagates.
- `reactive()` proxies plain objects and arrays only. `Map`, `Set`, `Date`, and class instances are returned unproxied, and changes inside them update nothing.
- Nested objects become reactive on first read. `reactive(x)` always returns the same proxy, and passing a proxy returns it unchanged.
- Getters on a reactive object are cached computeds, as in stores. Keep them pure.
- Array mutators (`push`, `splice`, `sort`, …) notify once per call. Callbacks of `map`, `find`, `forEach`, … receive reactive items.
- Reactivity lives in the proxy and the signal, not in values read out of them. `const { name } = form`, or a returned field set to `count()`, is a snapshot. Expose a getter instead.
- To expose a `signal` to bindings, return a getter, plus a setter if `rz-model` writes it: `get count() { return count(); }, set count(v) { count(v); }`. Getters on the returned object aren't cached: they re-run on every read. Move expensive logic into a `computed` or a getter on the `reactive` state.
- Use `effect(fn)` when everything `fn` reads should re-run it. Use `effect(compute, apply)` when what triggers it differs from what it reads: syncing `document.title`, the URL, or a chart library with state.
- `effect(compute, apply)` tracks only `compute`. It runs `apply(value, prev, stop)` now and whenever `compute`'s value changes (`!==`), with `prev` `undefined` on the first call. `{ defer: true }` skips the first call. `stop` ends the effect from any call, including the first. A signal works as `compute`: `effect(count, apply)`.
- An `effect` created during setup or in `connect()` stops with the scope. One created later (in a handler, a timer, or after an `await`) runs until stopped: `term.addEventListener('abort', effect(fn))`. An effect created inside `apply` stops before the next `apply` and when the outer effect stops.
- A function returned from an `effect` callback or from `apply` is its cleanup. It runs before each re-run and on stop, and reads inside it aren't tracked: `effect(() => { const id = setInterval(tick, state.delay); return () => clearInterval(id); })`. Any other return value is ignored.
- A throw in `fn`, `compute`, or `apply` propagates to the write that caused it, or out of `effect()`. The effect keeps tracking.

### Reactivity API

The reactivity functions exported from `rousejs`.

| Function | Returns | Use for |
| --- | --- | --- |
| `signal(value)` | A signal: `s()` reads, `s(v)` writes | A single value, exposed through a scope getter (plus a setter if `rz-model` writes it) |
| `reactive(object, options?)` | A deep proxy of a plain object or array | Objects and lists, returned from a scope as-is and mutated in place. `options` persists it; see [Persistence](#persistence) |
| `computed(fn)` | A cached derived value, read as `c()` | Derived values. Recomputes only after a value `fn` read changes. Keep `fn` pure |
| `effect(fn)` | A stop function | Side effects that follow state. Runs `fn` now and whenever what it read changes. A function `fn` returns runs as cleanup before each re-run and on stop |
| `effect(compute, apply, options?)` | A stop function | Side effects that follow one value. Runs `apply(value, prev, stop)` now and when `compute`'s value changes; only `compute` is tracked. `{ defer: true }` skips the first run. A function `apply` returns runs as cleanup, and effects `apply` creates stop with the next run |
| `batch(fn)` | `fn`'s result | Several writes at once: `batch(() => { state.a = 1; state.b = 2; })`. Effects and bindings run once, when the outermost `batch()` returns. Reads inside `fn`, computeds included, stay current. Rarely needed: use it when an effect that reads the writes is expensive or does I/O, or to move a keyed `rz-render` item |

### Persistence

`persist` keeps state in Web Storage across page loads. `reactive()` and `app.store()` take the same two options.

```js
const game = reactive({ guesses: [], gameId: 0 }, {
  persist: 'local',
  persistKey: 'myapp:game',
});

app.store('prefs', { theme: 'light' }, {
  persist: 'local',
  persistKey: 'myapp:prefs',
});
```

- `persist` is `'local'` (`localStorage`) or `'session'` (`sessionStorage`). `persistKey` is required and used verbatim as the storage key. Storage is shared across the origin, so pick a key that is stable across loads and unique to this state, such as `'myapp:game'`. Two live owners of one key on a page warn in dev.
- Restoring triggers no effects. An object takes each saved field over its initial value, so fields added later keep their defaults, and getters and methods are never overwritten. An array is replaced.
- Missing, corrupt, or mismatched saved data keeps the initial value. Unreadable storage or a failed write (quota, blocked storage) logs an error once per key, in production too. Later changes still try to save.
- Changes at any depth save the data fields as JSON, once per task: any number of writes in one handler save once, before the task ends. Getters and methods are never saved and never trigger a save.
- Saving follows the `effect` lifetime above: it stops with the scope when `reactive()` runs during setup or `connect()`, and otherwise runs for the page's lifetime. A save still queued when saving stops is written immediately. The saved entry is never cleared: call `localStorage.removeItem(key)`.
- Options apply only on an object's first `reactive()` call. Later calls, proxies, and values `reactive()` returns as-is (primitives, class instances, `Map`) warn in dev and persist nothing.

## Scopes

Scopes define behavior for one region of the page. The server renders the markup, a scope attaches state and methods to a region of it, and the directives inside refer to them by name. Each scope is self-contained: bare paths resolve against the nearest enclosing scope and never leak into an outer one. Scopes communicate through shared stores and DOM events. A scope is a synchronous setup function that returns a plain object. A scope is not a component: no template, props, or re-render. The returned object is not made reactive by default: build reactive state using `signal` and/or `reactive` (see [Reactivity](#reactivity)).

```js
import { reactive } from 'rousejs';

app.scope('search', ({ host, app, term }) => {
  // One reactive object holds the scope's state; bindings track every field
  const state = reactive({ query: '', results: [] });

  async function run() {
    // signal: term aborts the request if the scope is torn down mid-flight
    const { data, error } = await app.fetch(`/search?q=${encodeURIComponent(state.query)}`, {
      signal: term,
    });
    if (!error) {
      state.results = data.items;
    }
  }

  // Search once when half the region scrolls into view
  app.on(host, { intersect: 0.5 }, run, { once: true, signal: term });

  return {
    state,
    run,
    clear() { state.query = ''; },
    // Handlers get { el, e, render }; render.index is the clicked row
    remove({ render }) { state.results.splice(render.index, 1); },
    // Optional lifecycle hooks
    connect() {},
    disconnect() {},
  };
});
```

The markup inside `data-rz-scope="search"` names the keys the setup returned: `state.query`, `state.results`, `run`, `clear`, `remove`.

```html
<div data-rz-scope="search">
  <!-- Typing writes state.query; run fires 300 ms after typing stops. Escape anywhere clears -->
  <input 
    data-rz-model="state.query"
    data-rz-on="input|debounce-[300ms]: run, keydown|window.key-[escape]: clear"
  >
  <ul>
    <!-- One <li> per result, matched by id across re-renders -->
    <template data-rz-render="state.results" data-rz-key="id">
      <li>
        <span data-rz-text="~item::position"></span>. <span data-rz-text="~item.title"></span>
        <button data-rz-on="click: remove">x</button>
      </li>
    </template>
  </ul>
</div>
```

- The returned object is a plain API, not reactive: reassigning one of its keys updates nothing. Keep changing values inside `state`.
- Nested scopes are independent; share state and app-wide methods through a store, signal through DOM events (`dispatch(el, 'name', detail)` from `rousejs`).
- Register scopes at app level with `app.scope(name, setup)`, never inside another setup.

### Setup context

The setup function receives `{ host, app, term, scan }` (`ScopeCtx`).

| Member | Is | Use it to |
| --- | --- | --- |
| `host` | The `rz-scope` element | Read `host.dataset` parameters, or target `app.on(host, …)` |
| `app` | The app the scope is mounted in | Call `app.fetch`, `app.on`, `app.stores`, … |
| `term` | An `AbortSignal`, aborted on teardown | Pass `signal: term` to `app.on`, `app.fetch`, `app.sse`, and `app.interceptor` so they end with the scope |
| `scan(node)` | A function | Bind directives in a subtree you inserted, now instead of on the next observer pass. Safe to repeat. A node outside this scope's region is ignored |

### Handler context

Methods called from directives receive `{ el, e, render }` (`HandlerCtx`), with `this` as the object that holds the method, as in a JS method call: the scope for `save`, `actions` for `actions.save`, the store for `@cart.clear`, the item for `~item.toggle`. `rz-on` resolves its path on each trigger, so a keyed `rz-render` instance calls its current item.

| Member | Is |
| --- | --- |
| `el` | The element the directive is bound to |
| `e` | The triggering event. For a function called by a binding (`rz-text`, `rz-attr`, …), a synthetic `CustomEvent` |
| `render` | `{ item, index }` of the enclosing `rz-render` instance; both `null` outside one |

- A function at a path in `rz-text`, `rz-attr`, … is called the same way, and its return value is written.

### Lifecycle hooks

`connect()` and `disconnect()` are optional methods on the returned object. Both are called with `this` as that object and no arguments.

| Hook | Runs | Order |
| --- | --- | --- |
| `connect()` | Once per instance, after the region's directives bind | setup -> bind -> `connect()` -> `rz:scope:connect` |
| `disconnect()` | On teardown: the host is removed or moves to another app, or `app.destroy()` | `term` aborts -> bindings detach -> `disconnect()` -> `rz:scope:disconnect` |

- Use `connect()` for work that needs bound DOM: measuring, focusing, or mounting a third-party widget. Setup runs before any directive binds.
- With `rz-wake`, `connect()` waits for activation. Setup waits too, and never runs if the host leaves the DOM first.
- Prefer `signal: term` for cleanup. It also covers a setup that throws partway, which runs neither hook. Keep `disconnect()` for undo work `term` can't reach, such as a widget's own `destroy()`.
- Moving the host within the app keeps the instance: setup and hooks don't run again. A move into another app, or reinserting the host after an `await` or in a later event, tears it down and runs setup again.
- A throwing hook is logged; the mount or teardown still completes.

## Stores

Stores hold shared, app-wide state—anything that needs to outlive a single region of the page, sync with your server, or expose shared behavior across components. Any directive in your app can reach a store by prefixing its name with `@` (`@cart.items`, `click: @ui.openMenu`), even from inside nested scopes.

Under the hood, a store is a flat reactive object containing plain data, getters (which act as cached computeds—keep them pure), and methods where `this` is the store, as in any JS method call.

```js
const cart = app.store('cart', {
  items: [],
  get total() {
    return this.items.reduce((s, i) => s + i.price, 0);
  },
  clear() {
    this.items = [];
  },
}, { url: '/api/cart' });

cart.items.push({ id: 1, price: 5 }); // local only; the store now reads dirty
await app.stores.push('cart');        // PATCH /api/cart with the whole store

// Or autosave on every edit instead of calling push manually:
app.on({ edit: 'cart' }, () => app.stores.push('cart'), { debounce: 500 });
```

Using `url`, `app.stores.push()`, and the `edit`-to-push pattern requires the [sync plugin](#plugins). If you prefer keeping things declarative, you can define the store and its endpoint in a `<script>` tag and let `rz-push` handle saving on edit or click:

```html
<!-- Autosaves 500 ms after the last edit; the button saves on demand -->
<script
  type="application/json"
  data-rz-store="user: /api/user"
  data-rz-push="edit-[@user]|debounce-[500ms]: @user"
>{ "name": "Ada" }</script>

<input data-rz-model="@user.name">
<button
  data-rz-push="click: @user"
  data-rz-attr="disabled: @user::status.syncing"
>Save</button>
<span data-rz-class="unsaved: @user::status.dirty">Unsaved changes</span>
```

### Configuration & serialization rules

- **Return value & options:** `app.store(name, data, config?)` returns the reactive store itself (the exact same reference as `app.stores.get(name)`). With the sync plugin enabled, `config` accepts `url` along with standard request options like `headers`, `timeout`, and `credentials`.
- **Plain objects & JSON sync:** The root state must be a plain object—passing an array, class instance, `Map`, or `Date` will throw. When syncing, only JSON-serializable data is sent over the wire; getters and methods stay local and untouched. Values with a `toJSON()` method serialize as their return value (e.g., `Date` becomes an ISO string), while other non-plain objects like `Map` or `Set` serialize as `{}`.
- **Getters and methods survive updates:** Server responses and deposits change data fields only, so getters and methods stay as you defined them.
- **Web Storage persistence:** You can pass `persist` and `persistKey` in `config` to back a store with Web Storage (see [Persistence](#persistence)). Calling `remove()` or `destroy()` stops future saves without wiping the existing storage entry. Note that `<script data-rz-store>` declarations cannot use persistence.
- **Persisted stores don't use standing endpoints:** With sync, combining `persist` with `url` in `app.store()` or `app.stores.config()` throws, because the server and the saved copy would both claim the state on load. You can still run one-off syncs by passing an explicit URL—such as `app.stores.pull('prefs', { url: '/api/prefs' })`. The pull keeps unsaved edits, as any pull does, and the result is saved.

### Store sync

With the [sync plugin](#plugins), any store configured with an endpoint syncs as a whole unit. **Pushing** (`rz-push`, `app.stores.push`) sends the store as a `PATCH` request with `Content-Type: application/merge-patch+json`, while **pulling** (`rz-pull`, `app.stores.pull`) refreshes it via `GET`.

A few important behaviors to keep in mind when syncing:

- **Name the whole store:** `rz-push`, `rz-pull`, and `rz-deposit` must always reference the store name itself—even when placed directly on the store's own `<script>` tag (e.g., `<script data-rz-store="feed" data-rz-sse="ready: /feed" data-rz-deposit="@feed">`). Passing a nested path like `@user.profile` is rejected.
- **JSON Merge Patch (RFC 7396):** Server responses merge into existing state—omitted keys stay intact, nested objects merge recursively, arrays and primitives replace wholesale, and `null` deletes a key.
- **Local edits win during a pull:** A pull will never clobber a top-level key that has unsaved local edits. For edits made before the pull started, the key keeps its local value, remains dirty, and updates its `revert()` target to the incoming server value. If you want the server to win, call `app.stores.revert(name, key)` inside an `rz:store:patch` listener (rewriting that key in `rz:store:patch:before` won't override it).
- **Edits made mid-request skip the response:** If you edit the store while a push or pull is in flight, Rouse skips the whole response and fires `rz:store:patch:skipped` instead of `rz:store:patch`.
- **Listener rewrites:** An `rz:store:patch:before` rewrite applies to the store, not to the `revert()` baseline. A key the listener changes or removes reads dirty while the store differs from what the server sent, and the next push sends the store's value.
- **Overlapping pushes:** A push made while a request is in flight waits. If that request succeeds and unsaved changes remain, Rouse sends a single follow-up push. If it fails, the follow-up is dropped. Held promises resolve once nothing is in flight or left to send.
- **Failed pushes:** Your local state stays intact and dirty, and `status.error` captures the failure. To roll back automatically, listen for the error: `app.on('rz:push:error', () => app.stores.revert('cart'))`.

### Store status

When using the sync plugin, every store exposes a reactive, read-only status object via `@name::status` in markup or `app.stores.status(name)` in JavaScript.

| Field | Value |
| --- | --- |
| `syncing` | `'push'` or `'pull'` while a request is in flight, otherwise `false` |
| `error` | `{ code, message }` from the last failed push or pull, or `null` (clears automatically when the next request starts) |
| `lastSync` | Timestamp (`ms`) of the last time the store synced with the server, or `0` if it hasn't yet |
| `dirty` | `true` whenever the store has local edits the server hasn't confirmed |
| `dirtyRoots` | An object keyed by each dirty top-level property (e.g., `dirtyRoots.items`), rather than an array—use `Object.keys()` to list them |

### Declarative stores

You can declare a store directly in HTML using `<script type="application/json" data-rz-store="name: /endpoint">`. Rouse parses it during `app.start()`, or whenever a matching script is inserted into the DOM later. The script's text content provides the initial state and must be a JSON object (an empty body initializes the store as `{}`). Invalid JSON logs an error—even in production—and skips creating the store.

```html
<!-- When a server re-render swaps this script, the store re-seeds from the new body -->
<script type="application/json" data-rz-store="cart: /api/cart">
  { "items": [] }
</script>
```

Because the `<script>` element acts as the store's declaration, swapping it out with a new script of the same name re-declares the store in place:

- **Data:** The new JSON body replaces the current state, becomes the new `revert()` target, discards any unsaved edits, and marks the store clean. (If the new script has an empty body, existing data is preserved and only the config updates.)
- **Config:** With sync enabled, the endpoint, `rz-headers`, and `rz-request` options are read from the new script. Any option omitted from the new script is cleared—even if it was previously set via `app.stores.config()`—though JS-only options like `signal` and `mode` are preserved.

A few lifecycle quirks to note:

- Removing the `<script>` tag from the DOM does **not** delete the store; only `app.stores.remove(name)` does that.
- If a second `<script>` with the same name is added while the original is still on the page (or if the store was already created via `app.store()`), Rouse ignores it and logs a dev warning.
- Directives bind to the store instance rather than the `<script>` element, so existing `@cart` bindings keep working seamlessly across a re-declaration.

### Store manager methods

`app.stores` is a manager object—not a plain dictionary of stores—used to inspect, sync, and manipulate stores by name. Methods marked *sync* require the sync plugin.

| Method | Returns | Notes |
| --- | --- | --- |
| `get(name)` | The store, or `undefined` | Returns the same reactive object that `@name` reads in markup and `app.store()` returns. Mutating it updates bindings and marks the store dirty. Declarative `<script>` stores become available once `start()` runs. |
| `status(name)` *sync* | The store's status, or `undefined` | Returns the same reactive object as `@name::status` (see [Store status](#store-status)). |
| `isDirty(name, root?)` *sync* | `boolean` | Returns `true` if the store—or a specific top-level `root` key like `'items'` (not a nested path)—has unsynced edits. Updates on the microtask after an edit. |
| `snapshot(name)` | Plain deep copy of current data | Strips reactivity, getters, and methods so the result is safe to serialize. Calls `toJSON()` where available (a `Date` becomes an ISO string) and converts other non-plain objects (`Map`, `Set`) to `{}` with a dev warning. |
| `baseline(name)` *sync* | Plain deep copy of last synced data | The reference state that `revert()` restores and dirty checks compare against. Follows the same serialization rules as `snapshot()`. |
| `push(name)` / `pull(name)` *sync* | `Promise<void>` (never rejects) | Syncs the store; inspect `status(name).error` to check for failures. `push()` waits for any request in flight (see [Store sync](#store-sync)). `pull()` does nothing during a push. |
| `revert(name, path?)` *sync* | `boolean` (`true` if anything changed) | Rolls back to the last synced baseline, or restores a single field/branch when `path` is provided. |
| `commit(name)` *sync* | `void` | Marks the current local state as synced without making a network request. Useful when data reached the server out-of-band. |
| `update(name, state)` | The store | Replaces the store's data without sending a request. With sync, the new data becomes the `revert()` baseline and reads clean, so autosave never sends it. Use it only for data the server already holds, such as a server render. |
| `deposit(name, payload)` | `boolean` (`false` if missing or canceled) | Merges `payload` using JSON Merge Patch, matching `rz-deposit`. With sync, deposited keys are marked clean while any other unsaved edits stay dirty. |
| `config(name, partial)` *sync* | `void` | Merges `partial` into the store's sync options (`url`, `headers`, `timeout`, etc.). Throws if `url` is set on a persisted store. |
| `remove(name)` | `void` | Unregisters the store. Existing JS references continue working locally, but stop syncing and no longer fire `edit` triggers. |

## Render

Most HTML comes from the server, but some markup has to follow client state: a filtered list, an empty-state message. `rz-render` covers those cases by repeating a `<template>` over a value. In each instance, `~item` is that instance's item. Bare paths and `@store` paths resolve as they do outside the template.

```html
<!-- A keyed list from a store; each row reads its item through `~item` -->
<template data-rz-render="@todos.items" data-rz-key="id">
  <li>
    <span data-rz-text="~item::position"></span>. <span data-rz-text="~item.title"></span>
    <!-- Stores are reachable and bare paths fall through to the enclosing scope -->
    <span data-rz-text="@todos.owner"></span>
  </li>
</template>

<!-- Boolean mode: renders the instance while the value is true -->
<template data-rz-render="@todos.isEmpty"><p>Nothing to do.</p></template>
```

### Render modes

What `rz-render` renders for each kind of value, and what `~item` holds in each instance.

| Value | Renders | `~item` |
| --- | --- | --- |
| Array | One instance per item | The item, of any type |
| Plain object | One instance | The object |
| Number | `n` instances, floored; negative or non-finite renders none | The number, in every instance |
| Anything else (boolean mode) | One instance while truthy, none while falsy | The value |

- `~item` is the item in array mode and the rendered value in every other mode. `~item.field` needs an object; on a primitive it's `undefined`. `~item::index` / `~item::position` work in every mode.
- Each instance binds against its item: `~item.field`, nested `~item.user.name`. Metadata (`~item::index`, `~item::position`) is readable anywhere in the instance but read-only and not item data: `rz-model` can't write it and `rz-send` doesn't send it.
- Bare paths fall through to the enclosing scope. `~item` is the nearest item only; outer items aren't reachable.

### Keys

`rz-key` on the `<template>` names a field on each item, as a dot path without `~item` (`id`, `user.id`). Instances are matched to items by that value across re-renders.

- Without `rz-key`, instances are matched by position. DOM state (focus, input values, a running transition) stays at its index when items reorder. Key any list that reorders, filters, or is refetched.
- A keyed instance that moves keeps its DOM nodes and input values. It keeps focus and running CSS transitions only in browsers with `moveBefore()` (see [caniuse.com](https://caniuse.com/wf-move-before)). Move an item in one write (reassigning the array, `sort()`, `reverse()`) or inside `batch()`.
- An item whose key is missing or `null` is keyed by position, with a dev warning.
- An item whose key repeats an earlier item's isn't rendered, with only a dev warning.
- Give client-created items a key once, at creation: `items.push({ id: crypto.randomUUID(), text })`. Never generate a key in a getter.

### SVG

A `<template>` inside `<svg>` parses as an unknown SVG element, so `rz-render` there goes on a `<defs>`. Its children are the prototype. Instances are inserted after the `<defs>` as real SVG elements in the same `<svg>`, so several `<defs>` over the same items paint in document order.

```html
<svg viewBox="0 0 160 100">
  <!-- Every halo paints under every line -->
  <defs data-rz-render="routes" data-rz-key="id"><path class="halo" data-rz-attr="d: ~item.d" /></defs>
  <defs data-rz-render="routes" data-rz-key="id"><path class="line" data-rz-attr="d: ~item.d" /></defs>
</svg>
```

- Rouse moves the prototype out of the `<defs>` when it mounts, before scanning, so no query matches it. A clone or `outerHTML` of a mounted `<svg>` carries an empty `<defs>` that renders nothing.
- An `id` in the prototype repeats in every instance, with a dev warning. Keep real definitions (gradients, markers, `<use>` targets) in a separate `<defs>`.

### Selected items

A binding can't compare `~item::index` with a value. To mark selected, expanded, or active items, return a `selection()` from setup. Its item methods take the handler context, so a binding or a handler names them directly.

```js
import { selection } from 'rousejs';

app.scope('todos', ({ app }) => {
  const todos = app.stores.get('todos');
  // Clears when the user picks another filter
  return { selected: selection({ key: 'id', clearOn: () => todos.filter }) };
});
```

```html
<!-- `shown` is a store getter that applies `filter` to `items` -->
<template data-rz-render="@todos.shown" data-rz-key="id">
  <li data-rz-class="active: selected.isSelected" data-rz-on="click: selected.toggle"></li>
</template>
```

| Member | Does |
| --- | --- |
| `isSelected(ctx)` | Returns whether the item is selected. A change re-runs only the bindings whose result flips |
| `toggle(ctx)` | Selects or deselects the item, and returns whether it's now selected |
| `select(ctx)`, `deselect(ctx)` | Selects or deselects the item |
| `clear()` | Deselects every item |
| `set(keys)` | Replaces the selection from code |
| `keys` | The selected keys, in selection order. Reactive |

| Option | Default | Effect |
| --- | --- | --- |
| `multiple` | `false` | Selects items independently. Without it, selecting an item deselects the rest, and `set()` keeps the last key |
| `key` | Position | A field path that identifies an item (`'id'`). Without it, the selection stays on a position when the list reorders |
| `clearOn` | None | Clears the selection when the value it returns changes. Created during setup, it stops with the scope |

- Use `key` for a list that reorders or comes from a store, naming the same field as `rz-key`.
- `clearOn` fires when its value changes (`!==`). A sync response or deposit that includes an array replaces it, so `clearOn: () => todos.items` clears after every round trip. Follow the value that picks the list, such as a filter or page.
- An item without a key can't be selected, with a dev warning. That covers a missing field, and a call outside `rz-render` without `key`.
- Methods work detached, and a selection nested in a `reactive()` object stays unwrapped.

| Case | Approach |
| --- | --- |
| A list a scope getter derives | A flag on the item (`~item.open`). The getter rebuilds the items, which clears it |
| Store data, or more than one selected item | `selection()`, which keeps UI state out of synced data |
| One open section at a time | `<details name="group">`, with no JavaScript |

## Networking

Rouse speaks HTTP the way the browser does. Forms, methods, and encodings work as HTML defines them, and the server can steer a response with a header. There are three ways to talk to a server. Each has a directive and a JavaScript equivalent.

| Mechanism | Markup | JavaScript | Data flow | Responses go to |
| --- | --- | --- | --- | --- |
| [Fetch](#fetch-requests) | `rz-fetch` | `app.fetch` | One request, one response | `rz-place` (HTML), `rz-deposit` (JSON) |
| [Store sync](#store-sync) *sync* | `rz-push`, `rz-pull` | `app.stores.push`, `app.stores.pull` | A whole store to or from its endpoint | The store, as JSON Merge Patch |
| [Server-sent events](#server-sent-events) *sse* | `rz-sse` | `app.sse` | A stream of server messages | `rz-place` / `rz-deposit`, or `sse-[name]` triggers |

- Fetch and store sync share the app `headers`, `baseUrl`, `timeout`, [interceptors](#interceptors), [request headers](#request-headers), and [error handling](#errors).
- Streams share only `baseUrl`. `EventSource` sends no custom headers, so the rest doesn't apply.

## Fetch requests

`rz-fetch` extends what links and forms already do: send the element's data and put the response where it belongs, without a page load. A form's `action`, `method`, and `enctype` work as written. The payload is the element's own values plus its `rz-send` sources. An unset (`undefined`) source sends nothing. Precedence on a shared key: a later `rz-send` source -> an earlier one -> the element's own values. GET and HEAD send it as query parameters. Other methods send a body in the encoding you declare.

```html
<!-- GET /search?q=…: a field sends its own name and value -->
<input name="q" data-rz-fetch="input|debounce-[300ms]: /search" data-rz-place="#results">

<!--
POST a JSON body built from scope and store state;
the Content-Type picks the encoding
-->
<button
  data-rz-fetch="click: POST /notes"
  data-rz-send="title, @prefs"
  data-rz-headers="Content-Type: application/json"
>Save</button>

<!-- Files need multipart, declared the HTML way -->
<form action="/avatar" method="post" enctype="multipart/form-data" data-rz-fetch="submit">
  <input type="file" name="avatar"><button>Upload</button>
</form>
```

- **Payload.** A field sends `{ name: value }`; a nameless field sends nothing. A form sends what native submission would (`FormData`): its enabled fields, form-associated custom elements, `dirname` values, entries a `formdata` listener adds, and the submitter's name and value. A submitter's `formaction`, `formmethod`, and `formenctype` beat the form's. A fieldset or a `selector:` source sends enabled native fields only: no form-associated custom elements, `dirname` values, or `formdata` entries. Any other element sends only its `rz-send` sources.
- **Encoding**, for methods with a body. Precedence: `Content-Type` header (app `headers` or `rz-headers`) -> button `formenctype` -> form `enctype` -> `application/x-www-form-urlencoded`. Never inferred from the payload. A `Content-Type` that isn't JSON, urlencoded, or multipart sends form data under that type, with a dev warning.
- **`app.fetch` body.** An object is sent as JSON, `URLSearchParams` as urlencoded, and strings and native bodies (`FormData`, `Blob`, …) as is; a declared `Content-Type` wins. A body on GET or HEAD fails as `INVALID_REQUEST`: pass `params`. A `body` replaces the trigger element's data, and `rz-send` is ignored with a warning.

### Body encoding

How each payload value is sent under each encoding. GET and HEAD query parameters follow the urlencoded column.

| Value | JSON | urlencoded | multipart |
| --- | --- | --- | --- |
| String | Kept | Kept | Kept |
| Number, boolean | Kept, typed | String | String |
| Array | Kept | Repeated keys | Repeated keys |
| Nested object | Kept | Dropped, with a dev warning | Dropped, with a dev warning |
| `null`, `undefined` | `null` kept; an `undefined` key is omitted | Dropped | Dropped |
| File | Dropped, with a dev warning. A file input with nothing selected drops silently | Its name, with a dev warning | Sent |

### Request options

Per-request options, written as `rz-request` pairs in markup or `app.fetch` options in JavaScript.

| `rz-request` key | `app.fetch` option | Effect |
| --- | --- | --- |
| `timeout` | `timeout` | Abort after this long: a duration in markup (`5s`, `300`), ms in JS. Overrides the app `timeout`; an unreadable duration warns and keeps it |
| `abort-key` | `abortKey` | Share an abort key with other requests; see [Overlapping requests](#overlapping-requests) |
| `credentials` | `credentials` | `fetch` `credentials`: `omit`, `same-origin`, `include` |
| `keepalive` | `keepalive` | Let the request outlive the page. A bare key is `true` |
| `redirect` | `redirect` | `fetch` `redirect`: `follow`, `error`, `manual` |
| `cache` | `cache` | `fetch` `cache` mode: `no-store`, `reload`, … |

- Any other `rz-request` key warns and is ignored. Headers go in `rz-headers` and the indicator in `rz-indicator`.
- On a store script, the keys apply to every push and pull of the store (`abort-key` to pulls only). Precedence, later wins: app config -> store script -> `app.stores.config()` -> `push()` / `pull()` options.

### Request headers

Headers Rouse adds to fetches, pushes, and pulls.

| Header | Value | Sent by |
| --- | --- | --- |
| `Rouse-Request` | `true` | Requests to the page's origin |
| `Accept` | `application/json, text/html, image/svg+xml, */*;q=0.8` | Every request |

- A `null` value in `rz-headers`, app `headers`, or `app.fetch` `headers` drops any of them.
- `Rouse-Request` stays off cross-origin requests, where a custom header forces a CORS preflight that a third-party API may reject. A cross-origin server that reads it declares it: `rouse({ headers: { 'Rouse-Request': 'true' } })` or `data-rz-headers="Rouse-Request: true"`.

### Overlapping requests

Every request has an abort key: the trigger element's own by default, or a shared one from `rz-request="abort-key: search"` (`abortKey` in `app.fetch`). An `app.fetch` without `triggerEl` has none unless you set it. Keys are scoped to the app, so two apps on one page can use the same key without conflict.

| In flight under the key | A new request under it |
| --- | --- |
| A read (`GET`, `HEAD`, `OPTIONS`, `QUERY`) | Aborts it; the old request fires `:abort` |
| A write (any other method) | Is dropped, with no events |

- A write isn't aborted because the server may already have acted on it, so aborting would only discard its response.
- A `:config` listener, a `request` interceptor, or a store pull can't abort it either. A request that reaches a write's key this way isn't sent: it ends as `CANCELED` and fires `:abort`.

## Server responses

The server knows the most about its own response, so it gets the last word. It answers a Rouse request with HTML or JSON, and a `Rouse-*` response header overrides what the markup asked for.

```http
HTTP/1.1 200 OK
Content-Type: text/html
Rouse-Place: beforeend: #log
Rouse-Trigger: entry-added

<li>Saved at 10:42</li>
```

`Rouse-Place` appends the HTML to `#log`, overriding the trigger's `rz-place`. `Rouse-Trigger` dispatches `entry-added` from the trigger after `rz:fetch:success`. A `data-rz-on="entry-added: refresh"` on the trigger or an ancestor hears it.

### Response routing

How Rouse routes a fetch response from markup, by its parsed body (`data`). Code can take any response itself, from the `app.fetch` result or `rz:fetch:success`, and merge JSON into a store with `app.stores.deposit(name, data)`.

| `data` | Goes to |
| --- | --- |
| HTML: a string, from a response that isn't JSON | The `rz-place` targets (default: the trigger's `innerHTML`; `data-rz-place="null"` for none) |
| JSON: an object or array | The `rz-deposit` stores, merged as JSON Merge Patch. Nowhere without `rz-deposit` |
| JSON: a string, number, or boolean | Nowhere, with a dev warning |
| File: a `Blob` | Nowhere |

- **Routing isn't an event.** Placement and deposit run right after `:success` or `:error`, so stopping an event's propagation can't block them.
- **Not routed:** error responses, an empty body, and an `app.fetch` without `triggerEl`, unless the server sends `Rouse-Place` or `Rouse-Deposit`. An empty body with `Rouse-Place` places `''`, so a `204` with `Rouse-Place: delete` removes the trigger. See [Errors](#errors) for routing error responses.

### Response headers

The server can override the client with response headers. The header wins over the markup. Rouse acts on them only from a same-origin response, judged by the final URL after redirects: the origin it sends `Rouse-Request` to. A cross-origin response's `Rouse-*` headers are ignored, with a dev warning.

| Header | Effect | Applies to |
| --- | --- | --- |
| `Rouse-Place` | Replaces `rz-place` for this response, same grammar (`beforeend: #log`, `delete`). Beats `rz-place="null"` | fetch |
| `Rouse-Deposit` | Replaces `rz-deposit` for this response (`@results`) | fetch |
| `Rouse-Trigger` | Dispatches the named event from the trigger element after `:success`; `detail` is the response | fetch, push *sync*, pull *sync* |
| `Rouse-Redirect` | Navigates the page to the URL after `:success` or `:error` fires; the response doesn't route. `http(s)` URLs only, any origin | fetch |
| `Rouse-Replace-Url` | `history.replaceState` to the URL; same origin only. For a history entry, send `Rouse-Redirect` | fetch |

A redirect the browser follows (`3xx`) routes its final response like any other, whatever its origin. To refuse redirects, set `data-rz-request="redirect: error"`, which fails the request with `NETWORK_ERROR`.

## Server-sent events

Requires the sse plugin. Server-sent events let the server send updates without being asked. Rouse handles each message like a fetch response or an event, so a live feed uses the same `rz-place`, `rz-deposit`, and triggers as everything else. `rz-sse` opens an `EventSource`. An unnamed message is a payload, placed or deposited like a fetch response. A named message is an event that fires `sse-[name]` triggers.

```html
<!-- Unnamed messages append to #log; "stale" pulls @feed; "done" closes the stream -->
<section
  data-rz-sse="ready: /events"
  data-rz-place="beforeend: #log"
  data-rz-pull="sse-[stale]: @feed"
  data-rz-close="sse-[done]"
>
  <ul id="log"></ul>
</section>
```

The example's `rz-pull` also needs the sync plugin. The server's side of `/events`, in `text/event-stream` format. A blank line ends each message, and `event:` names it.

```event-stream
data: <li>Build 41 passed</li>

event: stale
data: {}

event: done
data: {}
```

- **Opening.** Any trigger opens the stream: `ready`, `wake`, `click`, …. One stream per element; a trigger on a live stream does nothing. `app.sse(url, options?)` opens one from JavaScript and returns a close function. Elements and `app.sse` calls on the same URL share one connection.
- **Unnamed messages.** A JSON object or array goes to the element's `rz-deposit` stores. Anything else is HTML for `rz-place`, which defaults to the element's `innerHTML`; `data-rz-place="null"` opts out. `app.sse` without `triggerEl` routes nothing: listen for `rz:sse:message` and branch on `event` (`'message'` when unnamed) and `data`.
- **Named messages.** `sse-[name]` hears the stream on its own element or a descendant; add `|root` to hear every stream in the app. Any directive takes it: `rz-on`, `rz-fetch`, `rz-pull`, `rz-close`.
- **Reconnects.** The browser reconnects after a dropped connection and resends `Last-Event-ID`. Each loss fires `rz:sse:error`; `preventDefault()` closes the stream instead. A non-200 response or a wrong `Content-Type` closes it for good.
- **Closing.** `rz-close` triggers, the `app.sse` close function or its `signal`, removing the element, or `app.destroy()`. After a stream closes by `rz-close`, a prevented `rz:sse:error`, or a rejected connection, the element's next open trigger opens a new connection. So does another `rz-sse` element or an `app.sse` call for that URL.
- **No request config.** `EventSource` can't send headers, so `rz-headers`, `rz-request`, interceptors, `rz-indicator`, and the `Rouse-*` response headers don't apply. Send cookies cross-origin with `app.sse(url, { withCredentials: true })`.

## Errors

A failed request is a result, not an exception. It never rejects: it resolves with `error` set and fires `rz:fetch:error` (`rz:push:error`, `rz:pull:error` for sync). Error responses skip `rz-place` and `rz-deposit`. A 4xx/5xx body reaches the page only if the server routes it with a header or your code renders it.

### Error codes

`error` is `null` on success, else `{ code, message, body?, parseError?, original? }`. `code` identifies the failure.

| `code` | Means |
| --- | --- |
| HTTP status (number) | Non-2xx response. `body` is the parsed error body; `parseError` is set if it didn't parse |
| `TIMEOUT` | The `timeout` elapsed |
| `CANCELED` | Aborted by a newer request, a signal, or `app.destroy()` (fires `:abort`, not `:error`), prevented in `:config`, or dropped by a guard |
| `NETWORK_ERROR` | No response, or the body failed to download; `original` is the thrown error |
| `PARSE_ERROR` | A 2xx body that couldn't be parsed: malformed JSON, or an event stream (open it with `rz-sse`) |
| `INVALID_REQUEST` | Can't be sent as written: a body on GET or HEAD, a URL that's missing or doesn't resolve, or a body or header that can't be serialized. A bad URL in markup or the `app.fetch` call fires no events |
| `INTERNAL_ERROR` | A `response` or `error` interceptor threw, or Rouse threw unexpectedly |

### Handling strategies

Pick by who owns the error UI. Strategies can be combined: a server-routed form error and an app-wide toast can handle the same response.

| Strategy | Mechanism | Fits |
| --- | --- | --- |
| Server-routed | `Rouse-Place` or `Rouse-Deposit` on the error response | Server-rendered error HTML, field validation; no client code |
| Trigger-local | `data-rz-on="rz:fetch:error: showError"` on the trigger or an ancestor | One form or widget |
| App-wide | `app.on('rz:fetch:error', fn)` | Toasts, logging, redirect to login on `401` |
| Interceptor | `app.interceptor('error', fn)` | Normalize, rewrite, or [retry](#retries) every failed fetch, push, and pull |
| Inline | `const { error } = await app.fetch(…)` | Code that calls `app.fetch` |
| Store sync *sync* | `@name::status.error`, `rz:push:error`, `rz:pull:error` | Failed push or pull |

```html
<!-- Field validation: a 422 JSON body deposits per-field messages -->
<script type="application/json" data-rz-store="form-errors">{}</script>

<form action="/signup" method="post" data-rz-fetch="submit">
  <input name="email" data-rz-class="invalid: @form-errors.email">
  <p data-rz-text="@form-errors.email"></p>
  <button>Sign up</button>
</form>
```

The server rejects an invalid email with a 422. `Rouse-Deposit` routes the JSON body into `@form-errors`, which marks the input invalid and shows the message.

```http
HTTP/1.1 422 Unprocessable Content
Content-Type: application/json
Rouse-Deposit: @form-errors

{ "email": "Enter a valid email address." }
```

Code can handle the same failures for the whole app: listen for the error event, or rewrite `error` before anything sees it.

```js
// App-wide: e.detail is the full response; data is the parsed error body
app.on('rz:fetch:error', (e) => {
  const { error, data } = e.detail;
  if (error.code === 401) {
    location.assign('/login');
  } else {
    toast(error.message);
  }
});

// Interceptor: listeners and app.fetch callers see the returned error
app.interceptor('error', (error) => {
  if (error.code === 'TIMEOUT') {
    error.message = 'The server took too long to respond.';
  }
  return error;
});
```

- **Clear field errors.** Send every field on each response, with `""` for valid ones, and send `Rouse-Deposit` on the success response too. A field left out keeps its old message.
- **Expired sessions.** Answer Rouse requests (`Rouse-Request: true`) with a `401` and `Rouse-Redirect: /login`. A `302` to the login page is followed by the browser and routes the login page into the fetch's target.
- **Bubbling.** Error events bubble to `app.root`, so one listener on a container handles every trigger inside it.
- **Order.** Error interceptors run before any error event.
- **Cancellations aren't errors.** `CANCELED` from a newer request or a signal fires `:abort`, not `:error`, so it needs no error UI.

## Interceptors

Interceptors are the one place to apply a policy to every request: auth, tracing, unwrapping an API envelope. They edit every fetch, push, and pull the app makes. They run in registration order, may be async, and each receives the previous one's result. `rz-sse` doesn't use them.

```js
// Request: add auth to every request; editing config in place needs no return
app.interceptor('request', async (config) => {
  config.headers.Authorization = `Bearer ${await getToken()}`;
});

// Response: unwrap an envelope before routing; the return replaces data
app.interceptor('response', (data) => data?.result ?? data);

// In a scope: removed when the scope tears down
app.interceptor('error', logError, { signal: term });
```

- **Throws.** A throw in a `request` interceptor fails the request as `NETWORK_ERROR`, with the thrown error as `original`, and runs the `error` phase, which can [retry](#retries) it. A throw in a `response` or `error` interceptor fails the request as `INTERNAL_ERROR` without running the `error` phase.
- **`config`** is the object that's sent: the same one `:config` listeners edit and `response.config` carries. `url` is absolute.
- **Interceptor or `:config` listener.** A listener can be limited to a subtree, can cancel with `preventDefault()`, receives `storeName` on a push or pull, and runs before indicators apply. It runs synchronously. An interceptor applies to every request and can await.
- **Some fields are read before interceptors run.** Indicators and `rz-disable` resolve first, so changing `indicator` or `triggerEl` in an interceptor has no effect. Change these in `:config`.
- **Opt-out.** `skipInterceptors: true` in `app.fetch` skips every phase for that call. Markup can't opt out.
- **Lifetime.** `app.interceptor` returns a teardown and takes `{ signal }`. In a scope, pass `signal: term`.

### Interceptor phases

What each phase receives, when it runs, and what its return does.

| Phase | Function | Runs | Return |
| --- | --- | --- | --- |
| `request` | `(config) => config \| void` | After `:start`, before sending | Merged into the config. Optional |
| `response` | `(data, response, config) => data` | On a 2xx response, before routing | Replaces `data`. Required |
| `error` | `(error, config, { resend, signal }) => error` | On any failure, including HTTP errors, timeouts, and cancellations | Replaces `error`, or ends the request with the response `resend()` returned. Required |

### Retries

Rouse never retries a failed request, since only the app knows which requests are safe to send twice. An `error` interceptor retries with the app's policy: `resend()` sends the request again with the same config, and returning its response ends the request with that response. Later `error` interceptors are skipped, since the resent request ran the whole chain. Any other return is the error.

```js
const attempts = new WeakMap();
const TRANSIENT = ['NETWORK_ERROR', 'TIMEOUT', 502, 503, 504];

app.interceptor('error', async (error, config, { resend, signal }) => {
  const n = (attempts.get(config) ?? 0) + 1;
  if (!TRANSIENT.includes(error.code) || config.method === 'POST' || n > 3) {
    return error;
  }
  attempts.set(config, n);
  await sleep(500 * 2 ** n, signal);
  return resend();
});

function sleep(ms, signal) {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const timer = setTimeout(resolve, ms);
    signal.addEventListener('abort', () => { clearTimeout(timer); resolve(); }, { once: true });
  });
}
```

- **The interceptor ends the loop.** A failed resend runs every `error` interceptor again, so cap the attempts, here with a count keyed by `config`.
- **Registration order decides what other interceptors see.** One registered before the retry sees every attempt's failure. One registered after sees only the final failure.
- **`signal` aborts on cancellation:** a newer request with the same `abortKey`, or the `signal` option. Then `resend()` sends nothing and returns `CANCELED`, so the request fires `:abort`. `timeout` doesn't abort `signal`; it applies to each attempt.
- **A `ReadableStream` body can't be resent.** The first attempt consumed it, so the resend fails as `NETWORK_ERROR`. Send a `Blob` to allow retries.
- **Request interceptors run again on the same config.** Setting a field is safe. Appending to one, such as adding to `config.url`, applies once per attempt.
- **Store sync sees one request.** Edits made during a push's retries go out in one follow-up push, and `rz:push:error` fires only if the last attempt fails. A newer pull cancels an older pull's retries.

| Runs once per request | Runs on every attempt |
| --- | --- |
| `:config`, `:start`, the terminal event, `:end` | Request interceptors |
| Indicators and `rz-disable` | The network request |
| A push or pull's `@name::status.syncing` | Response or error interceptors |

## Lifecycle events

Everything Rouse does can be observed with ordinary DOM events. It dispatches `rz:*` events as an app, scope, request, store, or stream changes state. Listen with `app.on`, or use one as a trigger in markup.

```js
// Report failed requests from anywhere in the app
app.on('rz:fetch:error', (e) => toast(`Request failed: ${e.detail.status}`));

// Add a header to fetches from one form; config is the object that gets sent
app.on(form, 'rz:fetch:config', (e) => {
  e.detail.config.headers['X-Form'] = form.id;
});

// Cancelable: veto an HTML placement
app.on('rz:dom:place:before', (e) => {
  if (!e.detail.payload.trim()) {
    e.preventDefault();
  }
});
```

### Event origins

Every event bubbles to `app.root`. Each fires from the element it describes. Once that element has left `app.root`, removed or moved into another app, the event fires from `app.root` instead, and the field in the last column names the element.

| Category | Events | Fires from | Identified by |
| --- | --- | --- | --- |
| App | `rz:app:*` | `app.root` | |
| Scope | `rz:scope:*` | The scope's host | `host` |
| Request (a network operation) | `rz:fetch:*`, `rz:push:*` *sync*, `rz:pull:*` *sync* | The trigger element, else `app.root` | `config.triggerEl` (`result.config.triggerEl` on push/pull `:success` / `:error`); push/pull also `storeName` |
| Destination (what a response changed) | `rz:store:patch*`, `rz:dom:place*` | The store's script (else `app.root`), or the placement target (its parent for `outerHTML` / `delete`) | `storeName`, `target` |
| Connection (a stream) | `rz:sse:*` *sse* | The `rz-sse` element | `config.triggerEl` |

- `rz:push:*` and `rz:pull:*` have the same events as `rz:fetch:*`.
- A destination event's `operation` or `source` names the cause.

### All lifecycle events

Every `rz:*` event, when it fires, and its `detail`.

| Event | When | Detail |
| --- | --- | --- |
| `rz:app:start` | `start()` begins, before the scan | `{ app }` |
| `rz:app:ready` | The frame after the first scan | `{ app }` |
| `rz:app:destroy` | `destroy()` | `{ app }` |
| `rz:scope:connect` | Bindings attached, after `rz-wake`. Not fired when setup throws | `{ instance, host }` |
| `rz:scope:disconnect` | Bindings detached; fires once for each `connect`. `instance` is for recognizing the scope, not calling it | `{ instance, host }` |
| `rz:fetch:config` | Before sending. **Cancelable**: prevented, nothing else fires. Edit `config` in place (absolute `url`, `method`, `headers`); it's the object sent | `{ config }`; push/pull add `storeName` |
| `rz:fetch:start` | Indicators applied. Request interceptors run and the request is sent next | as `:config` |
| `rz:fetch:success` | 2xx response. Exactly one of `:success`, `:error`, `:abort` fires | Fetch: the response `{ data, error, status, headers, response, config }`. Push/pull: `{ storeName, result }` |
| `rz:fetch:error` | Error status, network failure, or timeout | as `:success` |
| `rz:fetch:abort` | Aborted by a newer request or a signal | as `:config` |
| `rz:fetch:end` | Always last | as `:config` |
| `rz:store:patch:before` | Before a payload is applied. **Cancelable**; `payload` can be rewritten | `{ storeName, operation, data, payload }` |
| `rz:store:patch` | Payload applied | `{ storeName, operation, data, payload, response }` |
| `rz:store:patch:skipped` | An edit made during the request kept the response from applying. A deposit never skips | `{ storeName, operation, localData, serverData, response }` |
| `rz:dom:place:before` | Before placing. **Cancelable**; `payload` can be rewritten | `{ target, position, payload, source }` |
| `rz:dom:place` | Placed | `{ target, position, payload, source }` |
| `rz:sse:config` *sse* | Before the first connection, once. **Cancelable**; edit `config` in place | `{ config }` |
| `rz:sse:open` *sse* | Each successful (re)connection | `{ config }` |
| `rz:sse:message` *sse* | Every message. An unnamed one is placed or deposited first | `{ config, event, data, raw, lastEventId }` |
| `rz:sse:error` *sse* | Connection lost. **Cancelable**: prevented, no reconnect | `{ config, attempt }` |
| `rz:sse:close` *sse* | Stream closed | `{ config, reason }` |

- Request order is always `:config` -> `:start` -> one of `:success` / `:error` / `:abort` -> `:end`, and the request's outcome fires before any destination event (`rz:push:success` before `rz:store:patch:before`).
- `:config`, `:start`, `:abort`, and `:end` carry the same `config` object. Only `:config` listeners edit it: the others type it read-only.
- Destination events fire only when something changed, so failures appear only on the request events.
- Only real network operations fire request events. `update()` and triggers dropped by a guard (disconnected, disabled or inside a disabled `<fieldset>`, a sync already running, a write in flight) fire nothing.
- A stream has no final event per message and no `:end`: it opens once and receives many messages.

## Programmatic API

Markup covers the common cases, and JavaScript covers the rest. Everything markup does is also callable from JavaScript, through the app and a few package exports.

```js
// Request through the app's config and interceptors; never throws
const { data, error } = await app.fetch('/api/user', { timeout: 5000 });

// Listen with the same modifiers as markup: keyup|ctrl.key-[arrowup]
app.on('keyup', bump, { ctrl: true, key: 'ArrowUp' });

// Insert HTML the way rz-place would
app.place('#log', '<li>Done</li>', { position: 'beforeend' });

// With the sse plugin: open a stream and append each unnamed HTML message to #log
const close = app.sse('/events');
app.on('rz:sse:message', (e) => {
  const { event, data } = e.detail;
  if (event === 'message' && typeof data === 'string') {
    app.place('#log', data, { position: 'beforeend' });
  }
});
```

### App members

Methods and properties on the app that `rouse()` returns.

| Member | Returns | Notes |
| --- | --- | --- |
| `app.scope(name, setup)` | The app | Registers a scope; chainable |
| `app.store(name, data, config?)` | The store | Creates a store; see [Stores](#stores) |
| `app.start()` | | Scans and binds; a second call warns and does nothing |
| `app.destroy()` | | Unbinds everything, fires `rz:app:destroy`, and ends every listener and request. Terminal |
| `app.fetch(url, options?)` | `Promise<{ data, error, status, headers, response, config }>`; never rejects | Sends a request through the app's config and interceptors |
| `app.on([target,] event, callback, options?)` | A teardown function | Listens until the app is destroyed or `options.signal` aborts |
| `app.place(target, html, options?)` | `true` if anything was placed | Inserts HTML the way `rz-place` does |
| `app.sse(url, options?)` *sse* | A close function | Opens a stream, or joins one already open at that URL |
| `app.interceptor(phase, fn, options?)` | A teardown function | Adds an interceptor; phase is `'request'`, `'response'`, or `'error'`. See [Interceptors](#interceptors) |
| `app.stores` | The store manager | See [Store manager methods](#store-manager-methods) |
| `app.root` | The root element | Resolved from `config.root` at creation. Every event bubbles to it, and `app.on` listens on it by default |
| `app.config` | The resolved config | Read-only after creation. Per-request options go in `rz-request`, `app.fetch` options, or a `request` interceptor |
| `app.isReady` | `true` once `rz:app:ready` has fired | `false` until the frame after the first scan. Once it's `true`, a `ready` trigger fires immediately |

- `app.fetch` options: `method`, `body`, `headers`, `params`, `timeout`, `abortKey`, `signal`, `indicator`, `triggerEl`, `skipInterceptors`, and any other `RequestInit` field. Without `triggerEl` it reads nothing from the DOM and routes nothing (unless the server sends `Rouse-Place` / `Rouse-Deposit`).
- `app.on` target defaults to `app.root`. The event is one name or a one-key trigger-source descriptor; modifiers go in options, never in the name. `media-[(min-width: 640px)]|once` is `app.on({ media: '(min-width: 640px)' }, fn, { once: true })`; `edit-[@cart.items]` is `{ edit: 'cart.items' }` (no `@`).
- `app.place` target is an element or a selector within the app root (every match). Positions: `innerHTML` (default), `outerHTML`, `beforebegin`, `afterbegin`, `beforeend`, `afterend`, `delete`. Positions match case-insensitively, as in `insertAdjacentHTML` (`afterBegin` works), in `app.place`, `rz-place`, and `Rouse-Place`. An unknown position warns and places nothing; `app.place` returns `false`.
- `app.sse` options: `triggerEl`, `withCredentials`, `signal`.

### Package exports

Named exports from `rousejs`. The plugins are `sync` from `rousejs/sync` and `sse` from `rousejs/sse`.

| Export | Returns | Notes |
| --- | --- | --- |
| `rouse(config?)` | An app (`RouseApp`) | Also the default export. One app per root |
| `signal(value)` | A signal: `s()` reads, `s(v)` writes | See [Reactivity API](#reactivity-api) |
| `computed(fn)` | A cached derived value, read as `c()` | See [Reactivity API](#reactivity-api) |
| `effect(fn)`, `effect(compute, apply, options?)` | A stop function | See [Reactivity API](#reactivity-api) |
| `reactive(object, options?)` | A deep proxy of a plain object or array | See [Reactivity API](#reactivity-api) |
| `batch(fn)` | `fn`'s result | See [Reactivity API](#reactivity-api) |
| `selection(options?)` | A selection (`Selection`) | See [Selected items](#selected-items) |
| `dispatch(el, name, detail?, init?)` | The `CustomEvent` | Dispatches a bubbling event from `el`. Use it to signal between nested scopes |

## TypeScript

Rouse ships its own types. The JavaScript API is typed end to end. Markup is not: directive values are strings, so nothing checks `data-rz-text="usr.name"` against the scope. Keep logic in TypeScript, where it's checked, and keep directive values to short names.

```ts
import type { LifecycleEventMap, RenderHandlerCtx, ScopeSetup } from 'rousejs';

type Todo = { id: string; title: string };

// The type argument types host
const todos: ScopeSetup<HTMLUListElement> = ({ host }) => ({
  get count() { return host.children.length; },
  // Inside rz-render, render.item is the row's Todo
  remove({ render }: RenderHandlerCtx<Todo>) { /* render.item.id */ },
});

// app.on infers the detail from the event name
app.on('rz:fetch:error', (e) => console.warn(e.detail.status));

// Elsewhere, index LifecycleEventMap
el.addEventListener('rz:store:patch', (e) => {
  const { storeName } = (e as CustomEvent<LifecycleEventMap['rz:store:patch']>).detail;
});
```

### Exported types

Import these with `import type { … } from 'rousejs'`.

| Type | For |
| --- | --- |
| `RouseConfig` | Options for `rouse()` |
| `ScopeSetup<E>` | A setup function; `E` types `host` |
| `ScopeCtx<E>` | The setup's argument; see [Setup context](#setup-context) |
| `HandlerCtx<E>` | A handler's argument; see [Handler context](#handler-context) |
| `RenderHandlerCtx<Item, E>` | `HandlerCtx` narrowed for a handler bound only inside `rz-render`: `render.item` is `Item`, `render.index` is never `null`. Same object at runtime |
| `BindableValue` | What a binding can write |
| `ReactiveOptions` | `reactive()`'s options: `persist` with `persistKey` |
| `EffectOptions` | `effect(compute, apply, options?)`'s options: `defer` |
| `PersistStorage` | `'local' \| 'session'`, the `persist` values |
| `Selection<Key>` | What `selection()` returns; `Key` types `keys` and `set()` |
| `SelectionOptions` | `selection()`'s options: `multiple`, `key`, `clearOn` |
| `LifecycleEvent` | Union of every lifecycle event name |
| `LifecycleEventMap` | Lifecycle event name to `detail` type |
| `RousePlugin` | A plugin passed to `rouse({ plugins })` |
| `StoreOptions` | `app.store()` options a plugin adds; the sync plugin adds `url` and request options |

The sync plugin's types come from `rousejs/sync`: `StoreStatus` (`@name::status`), `SyncPolicy` (a store's sync config), and `SyncRequest` (`push()` / `pull()` options).

- `app.store('cart', data)` returns `data`'s type, so the store's fields, getters, and methods are typed. `app.stores.get<T>(name)` takes the type explicitly.
- `dispatch(el, name, detail)` checks `detail` when `name` is a lifecycle event.

## Multiple apps

An app is an isolation boundary. Each `rouse({ root })` has its own stores, scopes, interceptors, listeners, plugins, and config, so `@cart` in one app never reaches another app's `cart`. Use separate apps for micro-frontends or widgets that must stay isolated. One app per root; after `destroy()`, a new app can mount on the same element.

```js
// The page app owns the whole document
const page = rouse();
page.start();

// Later, a widget with its own app. Constructing it first marks the root,
// so the page app skips the widget's markup when it's inserted
const root = document.createElement('div');
const widget = rouse({ root, baseUrl: '/widget-api' });
widget.store('cart', { items: [] }); // a different cart from the page's @cart
document.querySelector('#sidebar').append(root);
widget.start();
```

- Apps can nest. A page app on the default `document.documentElement` with an embedded widget is nested. The outer app skips the inner app's markup, and a nested app mounted after the outer one started takes its markup over.
- Construct a nested app before inserting its root element, or the outer app binds that markup until the nested app exists.
- Events bubble across roots: an outer `app.on('rz:fetch:success', …)` or `sse-[name]|root` also hears the inner app's. To handle only your own app's events, check `e.target.closest('[data-rouse-app]') === app.root`.

## Silent pitfalls

The development build warns about most authoring mistakes. These fail without an error, at most a dev warning. Most do nothing; some do the wrong thing.

- **Modifiers need a pipe.** `click.debounce-[300ms]` is one event named `click.debounce` and never fires. Write `click|debounce-[300ms]`.
- **The render item is always `~item`.** `~` takes no other name: `~row.title` reads `undefined` and writes nothing.
- **Key names are exact.** `key-[entr]` never fires, and `keydown|enter` (no `key-[]`) fires on every key, with only a dev warning. `key-[ctrl]` is wrong: the key name is `control`, the held flag is `ctrl`.
- **Scope state isn't reactive by default.** A plain field or `let` returned from setup renders once and never updates; return a `reactive` object, or a `signal` behind a getter.
- **Only plain objects and arrays are reactive.** `reactive()` returns `Map`, `Set`, `Date`, and class instances unproxied, so changes inside them never update bindings.
- **Late effects outlive the scope.** An `effect` created in a handler, a timer, or after an `await` isn't stopped on teardown. Stop it when `term` aborts.
- **`batch()` ends at the first `await`.** Writes after an `await` inside the callback run unbatched, with only a dev warning. Batch the synchronous writes on each side of the `await` separately.
- **An accidental function return runs as a cleanup.** This applies to `effect(fn)` and to the `apply` of `effect(compute, apply)`: a returned function runs before every re-run and on stop. A concise arrow returns one without meaning to, as in `effect(() => state.onSave)` or `effect(compute, (v) => handlers[v])`. Use a block body. `compute` is never affected: its return is a value.
- **`compute` tracks only what it reads.** `effect(() => state.items, apply)` misses a `push`, and returning the same proxy compares equal, so mutations never reach `apply`. Return what matters: `state.items.length` or `[...state.items]`.
- **`compute` must return.** Without `return` it yields `undefined` every time, so `apply` runs once and never again.
- **Unbatched writes each run `apply`.** `effect(() => [state.query, state.page], apply)` runs `apply` twice when a handler writes both fields. Wrap the writes in `batch()`.
- **`apply` doesn't see its own writes.** When `apply` writes what `compute` reads, the effect doesn't re-run: `apply` never sees the written value, and the next `prev` is the value before the write. Normalize where the value is written.
- **Duplicate keys drop items.** An item whose `rz-key` value repeats an earlier item's isn't rendered, with only a dev warning.
- **Moving a keyed item takes one `batch()`.** `items.push(items.shift())` is two writes, and the first removes the item, so its instance is rebuilt without its input values or nested scope state. A swap also passes through a duplicate key and warns. Write `batch(() => items.push(items.shift()))`.
- **Interceptors must return.** A `response` or `error` interceptor's return replaces `data` or `error`, so returning nothing sets it to `undefined`.
- **Scope listeners and requests are app-wide.** `app.on` in a scope listens on the whole app unless you pass `host` first, and lasts as long as the app without `signal: term`. `app.fetch` likewise keeps running after teardown without `signal: term`.
- **A removed element doesn't hear its own teardown.** Removing an element fires its remaining events (`rz:scope:disconnect`, the teardown `rz:sse:close`, an in-flight request's terminal events) from `app.root`. A listener on the element or a removed ancestor misses them. Use `app.on` and match `e.detail.host` or `e.detail.config.triggerEl`. Inside a scope, clean up with `term` instead.
- **A removed trigger's response still lands.** Removing a trigger doesn't cancel its request, so a slow response can overwrite newer content in a shared target. Give competing triggers a shared `rz-request="abort-key: …"`.
- **Plugin markup needs its plugin.** Without `sync` or `sse` installed in that app, `rz-push`, `rz-pull`, `@store::status`, a store endpoint, `rz-sse`, and `sse-[name]` do nothing. The production build doesn't warn.
- **Register before scanning.** Register scopes and stores before the markup that names them is scanned. A store that a scope's `setup` creates is too late for bindings outside that scope. Registering a scope later doesn't attach it to elements already skipped, and a store registered later stays `undefined` in those bindings for good.
- **Stream events stay local.** `sse-[name]` hears only its own element's stream and descendants. A listener beside the stream needs `sse-[name]|root`.
- **Some events fire off the element.** `visibilitychange` fires on `document`, on both show and hide: use `page-visible` or `page-hidden`. `load|window` never fires if the app starts after load; use `ready`.
- **Network directives don't wait for a lazy scope.** `rz-fetch`, `rz-pull`, `rz-push`, and `rz-sse` inside a scope with `rz-wake` start at page load. Use the `wake` trigger: `data-rz-sse="wake: /events"`.
- **Wake waits for every trigger.** `rz-wake` is AND: `interact timeout-[5s]` waits for both.
- **Wake and close need a host directive.** `rz-wake` does nothing without `rz-scope`, and `rz-close` nothing without `rz-sse`.
- **Saved values beat changed defaults.** A persisted field restores its saved value on reload, so a new default, or an initial value read from a `data-*` attribute, applies only while nothing is saved. A field removed from the initial object also comes back from saved data.
- **Null in a payload deletes.** A store can hold `null`, but a pushed `null` removes the field on the server, and a `null` in a response or deposit removes the key from the store. A server serializer that omits empty values (Go `omitempty`) can never clear a field.
- **Placement defaults to the host.** A stream element without `rz-place` writes every unnamed HTML message into its own `innerHTML`. Use `data-rz-place="null"` to opt out.
- **Edit triggers watch data fields.** `edit-[@store.key]` filters on data fields. A setter writes its underlying field, so watching the accessor's key never fires.
- **CORS must allow the request and expose the response.** A cross-origin server must list every header the app adds in `Access-Control-Allow-Headers`, or the request fails as `Failed to fetch`. A push also needs `Content-Type` there and `PATCH` in `Access-Control-Allow-Methods`. The `Rouse-*` response headers need `Access-Control-Expose-Headers`, or Rouse ignores them.
- **Push isn't plain JSON.** Push bodies are `application/merge-patch+json`. A server parsing only `application/json` (Express `express.json()`) sees an empty body.
- **Streams send no headers.** `rz-headers`, `rz-request`, and interceptors don't apply to `rz-sse`; see [Server-sent events](#server-sent-events).
- **URLs can read as methods.** A relative URL spelled like an HTTP method is read as one: write `./query`, not `query`.
- **Scripts in placed HTML don't run.** `rz-place`, `Rouse-Place`, `rz-sse`, `rz-html`, and `app.place` insert HTML through `innerHTML`, which never runs `<script>`. Put behavior in a scope; the fragment's directives still bind.
- **Sanitize in `rz:dom:place:before`.** A `response` interceptor never sees stream messages or `app.place()` content, so a sanitizer there misses them.
