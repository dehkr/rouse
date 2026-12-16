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

Order matters because registration isn't retroactive. A scope or store registered after `start()` applies only to DOM scanned afterward, and a late interceptor or listener misses requests and events that already happened, such as a request from a `ready` trigger. A `<script data-rz-store>` store is the reverse case: it doesn't exist until `start()`, so code that runs earlier can't read it.

After the first scan, Rouse watches for added and removed nodes, so HTML you insert later is bound for you. A node moved within the app isn't torn down: scopes keep their state, `ready` triggers don't fire again, and bindings follow the scope the node lands in. That continues until `destroy()`, which tears down scopes and bindings, removes `app.on` listeners, and aborts in-flight requests. A destroyed app can't start again.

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

Each app installs its own plugins, so passing one to an app adds nothing to any other on the same page. A plugin also has to come from the same version as core, or `rouse()` throws before the app claims its root. In TypeScript, the plugin's options and methods don't exist until its module is imported. Without its plugin, the markup does nothing, and calling `app.sse()` or a plugin's `app.stores` methods throws.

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

`baseUrl` acts like a directory rather than a string prefix. With `baseUrl: '/api'`, `users` requests `/api/users`, but a leading slash replaces the base path, so `/users` requests `/users`. A full `http(s)` URL ignores the base.

Streams are configured separately: `headers`, `credentials`, and `timeout` don't apply to `rz-sse` or `app.sse()`. See [Server-sent events](#server-sent-events).

## Syntax

Rouse markup is plain HTML. Directives are ordinary `data-*` attributes with an `rz-` prefix, so any server template that can write an attribute can write Rouse. These docs shorten the names to `rz-on` and `rz-scope`, but in your markup write `data-rz-on` and `data-rz-scope`, since the short spelling is ignored.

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

Because a value only names things, there's no room for expressions, interpolation, or call arguments. `save(1)` looks for a key literally named `save(1)` and matches nothing, so define a getter or method in JavaScript and refer to it by name. When a method needs a parameter from the markup, put it in an ordinary `data-*` attribute:

```html
<button data-rz-on="click: archive" data-id="7">Archive</button>
```

A handler reads it from `el.dataset`, on the element carrying the directive. A scope setup reads `host.dataset`, from the `rz-scope` element.

Many directives accept a list of `key: value` pairs, and the separators are strict: pairs split on a comma plus whitespace (`, `), and a key splits from its value on a colon plus whitespace (`: `). If your text contains a separator, quote it, as in `data-rz-style="'color: red': hasError"`. Separators inside brackets, such as in inline JSON, are already safe. `rz-disable` and `rz-indicator` are the exception: each reads its whole value as one selector list, so `data-rz-disable="#e1, #e2"` works as written.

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

**`rz-model` values and triggers.** A checkbox gives a boolean, a `<select multiple>` gives an array, and `number` and `range` inputs give a number (`undefined` when empty). The default trigger depends on the element:

- Checkboxes, radios, and selects use `change`.
- Other inputs, textareas, and `contenteditable` use `input`.
- Custom elements have no default. They bind `.value`, and you name the trigger, as in `value-changed: @names.list.0`.

**`rz-fetch` URL and method.** Without a URL, the request uses the element's `href` or `action`, or a button's `formaction`, so `submit: PUT` keeps the form's `action`. Method precedence: button `formmethod` -> `rz-fetch` value -> form `method` -> `GET`. No other directive can set the method.

## Trigger grammar

Rouse doesn't guess when something should happen. Every event-driven directive spells out its triggers, and one grammar covers all of them: DOM events, timers, viewport and media changes, store edits, and server events. Whatever the source, it reads `when: what`. `rz-on`, `rz-fetch`, `rz-push`, `rz-pull`, `rz-sse`, and `rz-model` all take it. `rz-model` is the one that can also infer its trigger from the element type, since the type decides when a value changes.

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

Each value is a list of `triggers: subject` pairs. The triggers say when, and the subject says what happens, which depends on the directive:

- `rz-on` names a method.
- `rz-fetch` names a request.
- `rz-sse` names a stream URL.
- `rz-push` and `rz-pull` name a store.
- `rz-model` names a state path.

A comma and a space separate one pair from the next. Within a pair, triggers separated by spaces share the subject, so `data-rz-on="pointerover focusin: preload"` fires on either. Leave out the colon on `rz-on` or a network directive and the whole value is read as triggers: `data-rz-fetch="click"` takes its URL from `href` or `action`. `rz-wake` and `rz-close` never take a subject, only space-separated triggers, and a comma there logs a warning.

A trigger starts with a name: a built-in [source](#trigger-sources) such as `ready` or `edit-[@cart]`, or any DOM or custom event. Events include Rouse's lifecycle events (`data-rz-on="rz:fetch:success: stamp"`) and those a server sends with `Rouse-Trigger`. Colons inside event names are safe, because only a colon followed by whitespace ends the trigger. Any trigger works on any directive that takes the grammar. For example:

```html
<ul
  data-rz-fetch="edit-[@filters]|debounce-[400ms]: /search"
  data-rz-send="@filters"
></ul>
```

400 ms after the last edit to the `filters` store, this sends the filters to `/search` and puts the response in the list.

### Modifiers

After the trigger name, one `|` introduces modifiers, chained with dots, as in `click|once.prevent` or `input|debounce-[300ms]: search`. They filter a trigger, time it, or change where it listens. Some names and modifiers also take an argument in brackets after `-[`, such as `timeout-[5s]`, `media-[(min-width: 640px)]`, `debounce-[300ms]`, or `key-[enter]`. Each takes one argument, and commas inside the brackets are literal data.

Malformed triggers aren't guessed at. A second `|` (`click|a|b`), an empty segment (`click||once`), or a leading `|` warns and skips the trigger. An unknown modifier only warns. It's dropped and the trigger still works without it, so `keydown|enter` fires on every key. An argument on an event that takes none is ignored.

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

A `wait`, like a source's `delay`, is milliseconds (`300`) or a number with a unit: `ms`, `s`, or `m`. If a `debounce` or `throttle` wait can't be read (`debounce-[3oo]`), Rouse warns and uses the default.

Once a trigger names a key or a held flag, matching is exact. `keydown|key-[enter]` ignores Shift+Enter, so write `keydown|shift.key-[enter]` if that's what you want, while a bare `keydown` sees every key. To react while a modifier key is held, pair `keydown|key-[alt]` with `keyup|key-[alt]`, since modifier keys don't auto-repeat on macOS.

### Links and forms

A trigger on a link's `click` or a form's `submit` competes with the browser's own navigation, and the directive decides which one happens. On `rz-fetch`, `rz-push`, `rz-pull`, and `rz-sse`, the navigation is canceled, since the request takes its place. Any other trigger, `app.on` included, lets the browser navigate unless you add `prevent`, as in `data-rz-on="click|prevent: open"`.

Canceling has two limits. A trigger on `outside`, `window`, `document`, or `root` hears other elements' events, so by default it cancels nothing. And when a trigger would cancel a link's navigation, it ignores clicks made with Ctrl, Cmd, Shift, or Alt held, leaving the browser to open a new tab or window, or to download. To handle such a click yourself, name the modifier, as in `click|ctrl`.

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

A built-in source takes its own bracketed argument, but the only modifiers that apply are `once` and the timing ones (`debounce`, `throttle`, `leading`, `trailing`), plus `root` on `sse-[…]`. Any other is ignored without a warning.

## Reactivity

Rouse updates the DOM by tracking exactly what each binding reads, not by re-rendering. Every binding is backed by a fine-grained effect that re-runs only when one of its dependencies changes.

While stores are reactive out of the box, state inside a scope is only reactive when you build it using Rouse's reactivity primitives:

```js
import { batch, computed, effect, reactive, signal } from 'rousejs';

// count() reads, count(1) writes
const count = signal(0);

// Deep proxy; mutate in place
const form = reactive({ name: '', tags: [] });

// Cached derived value; label() reads
const label = computed(() => `${form.name} (${count()})`);

// Runs immediately and whenever label() changes
const stop = effect(() => console.log(label()));

// Tracks only form.name: reading count() inside the second function isn't tracked
effect(
  () => form.name,
  (name) => document.title = `${name} (${count()})`,
);

// Effects run once after both writes complete
const text = batch(() => {
  form.name = 'Ada';
  count(2);
  return label(); // Reads inside batch() stay current: text is 'Ada (2)'
});
```

### Reactivity API

The reactivity primitives exported from `rousejs`:

| Function | Returns | Use for |
| --- | --- | --- |
| `signal(value)` | A signal function: `s()` reads, `s(v)` writes | Holding a single reactive value, exposed via a scope getter (plus a setter if `rz-model` writes to it) |
| `reactive(object, options?)` | A deep proxy of a plain object or array | Objects and lists returned from a scope and mutated in place. Accepts optional `persist` settings (see [Persistence](#persistence)) |
| `computed(fn)` | A cached derived value, read via `c()` | Derived state that recomputes lazily, only when a dependency read inside `fn` changes. Keep `fn` pure |
| `effect(fn)` | A `stop()` function | Side effects that re-run whenever any dependency read inside `fn` changes. Return a function to run cleanup between runs and on stop |
| `effect(compute, apply, options?)` | A `stop()` function | Side effects driven by a single tracked expression, `compute`. Calls `apply(value, prev, stop)` now and when `compute`'s value changes (`{ defer: true }` skips the initial run) |
| `batch(fn)` | The return value of `fn` | Grouping multiple writes (`batch(() => { state.a = 1; state.b = 2; })`) so effects and DOM bindings flush once at the end. Rarely needed unless an effect does heavy work or you're reordering keyed `rz-render` items |

### Writing state

Writes are synchronous. The DOM updates as soon as you mutate state, so an event handler can write and then query an element that `rz-render` just inserted. Writing the value that's already there triggers nothing.

When several writes should land together, wrap them in `batch(fn)`, and the DOM waits until the outermost `batch()` returns. Store operations such as sync responses, deposits, `update()`, and `revert()` already do this for you. Keep `fn` synchronous, since writes after an `await` run unbatched. A throw inside `fn` doesn't undo anything: effects still run for the earlier writes, and the error propagates.

### What stays reactive

Reactivity lives in the proxy and the signal, not in the values you read out of them. Writing `const { name } = form`, or returning `{ count: count() }` from a scope, takes a snapshot that never updates. Return getters instead, plus a setter if `rz-model` needs to write back:

```js
return {
  get count() { return count(); },
  set count(v) { count(v); },
};
```

Those getters sit on a plain object, so they aren't cached and run again on every read. Move expensive work into `computed()`, or into a getter on a `reactive()` object. Getters there are cached computeds, just as they are in stores, so keep them pure.

`reactive()` proxies only plain objects and arrays. `Map`, `Set`, `Date`, and class instances come back as they are, so changes inside them update nothing. Proxying is lazy, with nested objects becoming reactive on first read, and stable: `reactive(x)` always returns the same proxy, and passing in a proxy returns it unchanged. Arrays behave as you'd expect. Each mutator call (`push`, `splice`, `sort`, …) notifies once, and iteration callbacks (`map`, `find`, `forEach`) receive reactive items.

### Effects

An effect comes in two forms. With `effect(fn)`, everything `fn` reads can trigger a re-run. When what you watch differs from what you update, as when syncing `document.title`, the URL, or a chart library, use `effect(compute, apply)` instead.

The split form tracks only what `compute` reads, and a signal works as `compute` too, as in `effect(count, apply)`. Rouse calls `apply(value, prev, stop)` right away, with `prev` set to `undefined`, and again whenever `compute` returns a different value (`!==`). With `{ defer: true }`, it skips that first run, and the next call receives the initial value as `prev`. Calling `stop()` cancels the effect from any run, including the first.

Either form can clean up after itself. A function returned from `fn` or `apply` runs before every re-run and when the effect stops. Reads inside it aren't tracked, and any other return value is ignored:

```js
effect(() => {
  const id = setInterval(tick, state.delay);
  return () => clearInterval(id);
});
```

How long an effect lives depends on where you create it. Effects created during scope setup or `connect()` stop with the scope. One created later, in an event handler, a timer, or after an `await`, is yours to stop, for example with `term.addEventListener('abort', effect(fn))`. An effect created inside another effect stops before the outer one runs again, and when the outer one stops.

If `fn`, `compute`, or `apply` throws, the error surfaces at the write that triggered it, or out of the initial `effect()` call. The effect stays subscribed and runs again on the next change.

### Persistence

Both `reactive()` and `app.store()` accept `persist` options to sync state with Web Storage across page loads:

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

Set `persist` to `'local'` (`localStorage`) or `'session'` (`sessionStorage`), and give it a `persistKey`, which is used verbatim as the storage key. The two go together, and passing only one throws. Web Storage is shared across your entire origin, so choose a key that's stable across loads and unique to this state, like `'myapp:game'`. Two live owners of one key on the same page log a dev warning.

Only an object's first `reactive()` call reads these options. Passing them on a later call, with an existing proxy, or with a non-plain value (a primitive, class instance, or `Map`) logs a dev warning and persists nothing.

#### Restoring

Rouse restores the saved state before anything observes it, so no effects fire. What you end up with depends on what was saved:

- **Nothing:** your initial value stays.
- **An object:** its top-level fields replace yours. A top-level field you add later keeps its default, but a saved nested object replaces your whole nested object. Getters and methods are never overwritten.
- **An array:** it replaces your initial one.
- **Corrupt data or the wrong type:** your initial value stays, and Rouse logs an error.

#### Saving

Rouse saves once right away, then after a change at any depth. It writes the data fields as JSON, once per task, so a handler that makes several writes triggers one storage write. Because of that first save, changing a default later doesn't reach returning visitors. Getters and methods are never saved and never trigger a save. If storage is blocked or full, Rouse logs an error and tries again on later changes. Restore and save errors are logged in production too.

A persisted store saves until you call `app.stores.remove()` or `app.destroy()`, wherever you created it. A `reactive()` object lasts as long as an `effect` created in the same place would: it stops with the scope when created during setup or `connect()`, and otherwise runs for the life of the page. A pending save is written as saving stops.

Rouse never deletes storage entries, so clear one yourself when you're done with it:

```js
localStorage.removeItem('myapp:game'); // or sessionStorage
```

## Scopes

A scope gives one region of the page its behavior. The server renders the markup, the scope attaches state and methods to it, and the directives inside refer to them by name. It isn't a component, though: there's no template, no props, and no re-render.

In code, a scope is a synchronous setup function that returns a plain object. You register it once on the app with `app.scope(name, setup)`, never from inside another setup. An async setup throws, and if setup fails partway, Rouse logs the error, leaves the region unbound, and runs neither lifecycle hook.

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

The object a setup returns is a plain API rather than reactive state, so reassigning one of its keys updates nothing. Anything that changes belongs in `reactive()` state or a `signal` (see [Reactivity](#reactivity)).

Each scope also keeps to itself. A bare path resolves against the nearest enclosing scope and never reaches into an outer one, even when scopes are nested. When two scopes need to cooperate, put the shared state or methods in a store, or send a DOM event with `dispatch(el, 'name', detail)` from `rousejs`. The event bubbles, so a scope that isn't an ancestor of `el` listens with the `root` modifier, as in `data-rz-on="name|root: handler"`, or with `app.on`.

### Delaying activation

By default, a scope activates once the app is up. To hold one back until something happens, add `rz-wake` with one or more triggers, all of which have to fire:

```html
<section data-rz-scope="comments" data-rz-wake="intersect">
```

Until then, setup hasn't run and the scope's directives aren't bound, and a host removed while waiting never runs setup. Network directives are the exception. `rz-fetch`, `rz-pull`, `rz-push`, and `rz-sse` inside it start at page load unless they use the `wake` trigger, as in `data-rz-sse="wake: /events"`. The app's `wake` config option changes the default for every scope.

### Setup context

The setup function receives one argument, `{ host, app, term, scan }` (`ScopeCtx`).

| Member | Is | Use it to |
| --- | --- | --- |
| `host` | The `rz-scope` element | Read `host.dataset` parameters, or target `app.on(host, …)` |
| `app` | The app the scope is mounted in | Call `app.fetch`, `app.on`, `app.stores`, … |
| `term` | An `AbortSignal`, aborted on teardown | Pass `signal: term` to `app.on`, `app.fetch`, `app.sse`, and `app.interceptor` so they end with the scope |
| `scan(node)` | A function | Bind a subtree you inserted right away. Safe to repeat |

Rouse binds inserted markup on its own, on the next observer pass. `scan` brings that forward for the directives that show state or call methods, such as `rz-text`, `rz-model`, and `rz-on`, while request directives such as `rz-fetch` and nested scopes still wait for the pass. It only reaches this scope's region. Calling it during setup does nothing, since Rouse binds the whole region as soon as setup returns.

### Handler context

Methods called from directives receive `{ el, e, render }` (`HandlerCtx`).

| Member | Is |
| --- | --- |
| `el` | The element the directive is bound to |
| `e` | The triggering event. For a function called by a binding (`rz-text`, `rz-attr`, …), a synthetic `CustomEvent` |
| `render` | `{ item, index }` of the enclosing `rz-render` instance. Both are `null` outside one |

Inside a method, `this` is the object that holds it, as in any JS method call: the scope for `save`, `actions` for `actions.save`, the store for `@cart.clear`, and the item for `~item.toggle`. Because `rz-on` resolves its path on each trigger, a keyed `rz-render` instance always calls its current item. Display bindings call functions the same way, so when a path in `rz-text`, `rz-attr`, or a similar directive names a function, Rouse calls it and writes the return value.

### Lifecycle hooks

`connect()` and `disconnect()` are optional methods on the returned object. Both are called with `this` as that object, and with no arguments.

| Hook | Runs | Order |
| --- | --- | --- |
| `connect()` | Once per instance, after the region's directives bind | setup -> bind -> `connect()` -> `rz:scope:connect` |
| `disconnect()` | On teardown: the host is removed or moves to another app, or `app.destroy()` | `term` aborts -> bindings detach -> `disconnect()` -> `rz:scope:disconnect` |

Setup runs before any directive binds, so work that needs bound DOM, such as measuring, focusing, or mounting a third-party widget, belongs in `connect()`. If either hook throws, Rouse logs the error and still completes the mount or teardown.

For cleanup, reach for `signal: term` first, since teardown aborts it even when setup failed partway. Keep `disconnect()` for undo work `term` can't reach, such as a widget's own `destroy()`.

Moving the host within the app keeps the instance, so setup and hooks don't run again. A move into another app tears it down and runs setup again, and so does reinserting the host after an `await` or in a later event.

## Stores

Stores hold shared, app-wide state—anything that needs to outlive a single region of the page, sync with your server, or expose shared behavior across components. Any directive in your app can reach a store by prefixing its name with `@` (`@cart.items`, `click: @ui.openMenu`).

Under the hood, a store is a single reactive object containing plain data, getters (which act as cached computeds), and methods where `this` is the store, as in any JS method call.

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

cart.items.push({ id: 1, price: 5 }); // Local only; the store now reads dirty
await app.stores.push('cart'); // PATCH /api/cart with the whole store

// Or autosave on every edit instead of calling push manually:
app.on({ edit: 'cart' }, () => app.stores.push('cart'), { debounce: 500 });
```

Using `url`, `app.stores.push()`, and the `edit`-to-push pattern requires the [sync plugin](#plugins). If you prefer keeping things declarative, you can define the store and its endpoint in a `<script>` tag and let `rz-push` handle saving on edit or click. The markup can also follow the sync through `@user::status`, a read-only [status object](#store-status) the plugin keeps for each store:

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

### Store shape and options

`app.store(name, data, config?)` returns the reactive store itself, the exact same reference as `app.stores.get(name)`, and throws if the name is taken. With the sync plugin enabled, `config` accepts `url` along with standard request options like `headers`, `timeout`, and `credentials`.

The root state must be a plain object, so passing an array, class instance, `Map`, or `Date` throws. Server responses and deposits change data fields only, which leaves getters and methods as you defined them. Getters and methods stay local during a sync too, since only JSON-serializable data goes over the wire. A value with a `toJSON()` method serializes as its return value (a `Date` becomes an ISO string), while other non-plain objects such as `Map` or `Set` serialize as `{}`.

### Persisted stores

Pass `persist` and `persistKey` in `config` to back a store with Web Storage (see [Persistence](#persistence)). Calling `app.stores.remove()` or `app.destroy()` stops future saves without wiping the stored entry. A store declared in markup (`<script data-rz-store>`) can't be persisted.

A persisted store can't also have an endpoint. With sync, combining `persist` with `url` in `app.store()` or `app.stores.config()` throws, because the server and the saved copy would both claim the state on load. You can still run a one-off sync by passing a URL:

```js
app.stores.pull('prefs', { url: '/api/prefs' });
```

The pull keeps edits made since the page loaded, as any pull does, and its result is saved. Edits restored from storage count as synced, though, so the pull replaces them.

### Store sync

With the [sync plugin](#plugins), any store configured with an endpoint syncs as a whole unit. **Pushing** (`rz-push`, `app.stores.push`) sends the store as a `PATCH` request with `Content-Type: application/merge-patch+json`, while **pulling** (`rz-pull`, `app.stores.pull`) refreshes it via `GET`.

#### Responses

`rz-push`, `rz-pull`, and `rz-deposit` always name the whole store, even on the store's own `<script>` tag. A nested path like `@user.profile` is rejected.

```html
<script
  type="application/json"
  data-rz-store="feed"
  data-rz-sse="ready: /feed"
  data-rz-deposit="@feed"
></script>
```

Server responses merge into existing state as a JSON Merge Patch (RFC 7396): omitted keys stay intact, nested objects merge recursively, arrays and primitives replace wholesale, and `null` deletes a key.

#### Unsaved edits

A pull never clobbers a top-level key that has unsaved local edits. When those edits predate the pull, the key keeps its local value, remains dirty, and updates its `revert()` target to the incoming server value. If you want the server to win, call `app.stores.revert(name, key)` inside an `rz:store:patch` listener. Rewriting that key in `rz:store:patch:before` won't override it.

Edits made while a push or pull is in flight go further: Rouse skips the whole response and fires `rz:store:patch:skipped` instead of `rz:store:patch`.

An `rz:store:patch:before` rewrite applies to the store, not to the `revert()` baseline. A key the listener changes or removes reads dirty while the store differs from what the server sent, and the next push sends the store's value.

#### Concurrent and failed requests

A push made while a request is in flight waits. If that request succeeds and unsaved changes remain, Rouse sends a single follow-up push, and if it fails, the follow-up is dropped. Held promises resolve once nothing is in flight or left to send. Pulls don't queue: an `rz-pull` trigger is dropped while a request is in flight, and a second `app.stores.pull()` replaces the first.

A failed push keeps your local state intact and dirty, and `status.error` records the failure. To roll back automatically, listen for the error:

```js
app.on('rz:push:error', (e) => app.stores.revert(e.detail.storeName));
```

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

You can declare a store directly in HTML with `<script type="application/json" data-rz-store="name">`. To sync it with your server, add an endpoint after the name, as in `data-rz-store="name: /endpoint"`, which needs the [sync plugin](#plugins). Rouse parses the script during `app.start()`, or whenever a matching script is inserted into the DOM later. The script's text content provides the initial state and must be a JSON object (an empty body initializes the store as `{}`). Invalid JSON logs an error—even in production—and skips creating the store.

```html
<!-- When a server re-render swaps this script, the store re-seeds from the new body -->
<script type="application/json" data-rz-store="cart: /api/cart">
  { "items": [] }
</script>
```

Because the `<script>` element acts as the store's declaration, swapping it out with a new script of the same name re-declares the store in place:

- **Data:** The new JSON body replaces the current state, becomes the new `revert()` target, discards any unsaved edits, and marks the store clean. (If the new script has an empty body, existing data is preserved and only the config updates.)
- **Config:** With sync enabled, the endpoint, `rz-headers`, and `rz-request` options are read from the new script. Any option omitted from the new script is cleared—even if it was previously set via `app.stores.config()`—though JS-only options like `signal` and `mode` are preserved.

The store outlives its script. Removing the `<script>` tag doesn't delete it, since only `app.stores.remove(name)` does that. Directives bind to the store rather than the element, so `@cart` bindings keep working across a re-declaration. A second `<script>` with the same name is ignored with a dev warning if the original is still on the page, or if `app.store()` created the store.

### Store manager methods

`app.stores` is a manager object—not a plain dictionary of stores—used to inspect, sync, and manipulate stores by name. Methods marked *sync* require the sync plugin.

| Method | Returns | Notes |
| --- | --- | --- |
| `get(name)` | The store, or `undefined` | Returns the same reactive object that `@name` reads in markup and `app.store()` returns. Mutating it updates bindings and marks the store dirty. Declarative `<script>` stores become available once `start()` runs. |
| `status(name)` *sync* | The store's status, or `undefined` | Returns the same reactive object as `@name::status` (see [Store status](#store-status)). |
| `isDirty(name, root?)` *sync* | `boolean` | Returns `true` if the store—or a specific top-level `root` key like `'items'` (not a nested path)—has unsynced edits. Updates on the microtask after an edit. |
| `snapshot(name)` | Plain deep copy of current data | Strips reactivity, getters, and methods so the result is safe to serialize. Calls `toJSON()` where available (a `Date` becomes an ISO string) and converts other non-plain objects (`Map`, `Set`) to `{}` with a dev warning. |
| `baseline(name)` *sync* | Plain deep copy of last synced data | The reference state that `revert()` restores and dirty checks compare against. Follows the same serialization rules as `snapshot()`. |
| `push(name, options?)` / `pull(name, options?)` *sync* | `Promise<void>` (never rejects) | Syncs the store; inspect `status(name).error` to check for failures. `push()` waits for any request in flight (see [Store sync](#store-sync)). `pull()` does nothing during a push. `options` override the store's config for one request. |
| `revert(name, path?)` *sync* | `boolean` (`true` if anything changed) | Rolls back to the last synced baseline, or restores a single field/branch when `path` is provided. |
| `commit(name)` *sync* | `void` | Marks the current local state as synced without making a network request. Useful when data reached the server out-of-band. |
| `update(name, state)` | The store | Replaces the store's data without sending a request. With sync, the new data becomes the `revert()` baseline and reads clean, so autosave never sends it. Use it only for data the server already holds, such as a server render. Throws if the store doesn't exist or `state` isn't a plain object. |
| `deposit(name, payload)` | `boolean` (`false` if missing or canceled) | Merges `payload` using JSON Merge Patch, matching `rz-deposit`. With sync, deposited keys are marked clean while any other unsaved edits stay dirty. |
| `config(name, partial)` *sync* | `void` | Merges `partial` into the store's sync options (`url`, `headers`, `timeout`, etc.). Throws if `url` is set on a persisted store. |
| `remove(name)` | `void` | Unregisters the store. Existing JS references continue working locally, but stop syncing and no longer fire `edit` triggers. |

## Render

While most markup comes from the server, dynamic UI often needs to react to client state—like rendering a filtered list, toggling an empty-state message, or repeating SVG paths. `rz-render` handles this by stamping out instances of a `<template>`, or a `<defs>` inside SVG, based on a reactive value. Inside each rendered instance, `~item` points to that instance's value, while bare paths and `@store` paths resolve just as they do outside the template.

```html
<!-- A keyed list from a store; each row reads its item through `~item` -->
<template data-rz-render="@todos.items" data-rz-key="id">
  <li>
    <span data-rz-text="~item::position"></span>. <span data-rz-text="~item.title"></span>
    <!-- Store paths resolve as they do outside the template -->
    <span data-rz-text="@todos.owner"></span>
  </li>
</template>

<!-- Boolean mode: renders the instance while the value is true -->
<template data-rz-render="@todos.isEmpty"><p>Nothing to do.</p></template>
```

### Render modes

`rz-render` adapts its behavior based on the type of value you bind to it:

| Value | Renders | `~item` |
| --- | --- | --- |
| Array | One instance per item | The item (of any type) |
| Plain object | One instance | The object itself |
| Number | `n` instances, floored; negative or non-finite renders none | The number, in every instance |
| Anything else (boolean mode) | One instance while truthy, none while falsy | The evaluated value |

Reading a field (`~item.field`, or nested like `~item.user.name`) needs an object, and on a primitive it's `undefined`. `~item::index` and `~item::position` work in every mode and are readable anywhere in the instance, but they're read-only metadata rather than item data, so `rz-model` can't write them and `rz-send` doesn't send them. `~item` always means the nearest item, with no way to reach an outer one.

### Keys

`rz-key` on the `<template>` names a field on each item, as a dot path without `~item` (`id`, `user.id`). Instances are matched to items by that value across re-renders. Without it, they're matched by position, so DOM state such as focus, input values, or a running transition stays at its index when items reorder. Key any list that reorders, filters, or is refetched.

A keyed instance that moves keeps its DOM nodes and input values. It keeps focus and running CSS transitions only in browsers with `moveBefore()` (see [caniuse.com](https://caniuse.com/wf-move-before)). Move an item in one write (reassigning the array, `sort()`, `reverse()`) or inside `batch()`, because a two-step move such as `items.push(items.shift())` removes the item first and rebuilds its instance.

An item whose key is missing or `null` is keyed by position, and one whose key repeats an earlier item's isn't rendered at all. Either way, the only sign is a dev warning. Give client-created items a key once, at creation, and never generate one in a getter:

```js
items.push({ id: crypto.randomUUID(), text });
```

### SVG

Because browsers parse `<template>` inside an `<svg>` as an unknown SVG element rather than a document fragment, `rz-render` belongs on a `<defs>` element instead. Rouse uses the children of `<defs>` as its prototype and inserts rendered instances immediately after `<defs>` as real SVG elements, so several `<defs>` over the same items paint in document order.

```html
<svg viewBox="0 0 160 100">
  <!-- Every halo paints under every line -->
  <defs data-rz-render="routes" data-rz-key="id">
    <path class="halo" data-rz-attr="d: ~item.d" />
  </defs>
  <defs data-rz-render="routes" data-rz-key="id">
    <path class="line" data-rz-attr="d: ~item.d" />
  </defs>
</svg>
```

Rouse moves the prototype out of the `<defs>` on mount, so no query matches it, and a clone or `outerHTML` of a mounted `<svg>` carries an empty `<defs>` that renders nothing. An `id` in the prototype repeats in every instance, with a dev warning, so keep real definitions (gradients, markers, `<use>` targets) in a separate `<defs>`.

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
<ul data-rz-scope="todos">
  <!-- `shown` is a store getter that applies `filter` to `items` -->
  <template data-rz-render="@todos.shown" data-rz-key="id">
    <li data-rz-class="active: selected.isSelected" data-rz-on="click: selected.toggle"></li>
  </template>
</ul>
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
| `key` | Position | A field path that identifies an item (`'id'`). Without it, the selection stays on a position when the list reorders. Set it for a list that reorders or comes from a store, naming the same field as `rz-key` |
| `clearOn` | None | Clears the selection when the value it returns changes. Created during setup, it stops with the scope |

`clearOn` fires when its value changes (`!==`). A sync response or deposit that includes an array replaces it, so `clearOn: () => todos.items` clears after every round trip. Follow the value that picks the list instead, such as a filter or page.

An item without a key can't be selected, with a dev warning. That covers an item missing the `key` field, and any call to an item method from outside `rz-render`. Use `set()` there. The methods work detached, and a selection stored inside a `reactive()` object stays unwrapped.

#### Choosing the right pattern

`selection()` isn't always the right tool:

| Case | Approach |
| --- | --- |
| A derived list built by a scope getter | Add a UI flag to each derived item (e.g., `~item.open`). It resets whenever the getter builds new item objects |
| Store data, or multi-select UI | Use `selection()` so transient UI state stays out of your store data |
| Single-open accordion sections | Use native `<details name="group">`—no JavaScript required |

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
