# Rouse

## Introduction

Rouse is a JavaScript library for reactive UI and server-driven HTML. Keep rendering HTML on your server and still get rich client-side state, without the overhead of a full SPA. HTML attributes wire things up while logic stays in reusable, testable JavaScript. Server updates and client reactivity share one system and one syntax, giving you a versatile tool to build anything from simple CRUD apps to live dashboards or interactive games.

> **Rouse is pre-release software.** This documentation covers Rouse version 0.19.0. The source is on [GitHub](https://github.com/dehkr/rouse), and the package is available on [npm](https://www.npmjs.com/package/rousejs).

### Features

- **Reactive state.** Model UI state in local [scopes](#scopes) and app-wide [stores](#stores). Stores are [reactive](#reactivity) by default, while scopes opt in with a [reactive proxy or signal primitives](#reactivity-api) (built on [alien-signals](https://github.com/stackblitz/alien-signals), bundled in). Updates are fine-grained: only the bindings that read a changed value re-run.
- **Native client rendering.** [Render](#render) dynamic lists and conditional views from reactive state with `<template>` elements. With [keyed reconciliation](#keys), reordering a list moves its existing DOM instead of rebuilding it. Built-in [selection tracking](#selected-items) marks selected items without writing UI state into your data, and updates only the affected bindings.
- **Networking.** [Fetch](#fetch-requests) HTML fragments or JSON on any event, straight from attributes. With [response headers](#response-headers), the server can change where content goes, update stores, or redirect—even on [error responses](#request-errors). It can also trigger client-side events when a request succeeds. With the [sse plugin](#plugins), the server can push updates over [server-sent event streams](#server-sent-events), whose messages can place HTML, update stores, or fire named events.
- **State synchronization.** With the [sync plugin](#plugins), give a store an endpoint and keep it in [sync with your server](#store-sync) over plain HTTP, with [dirty tracking](#store-status) and protection for [edits made mid-request](#unsaved-edits).
- **Deferred activation.** A setup function turns any element into a scope, and that scope can delay its setup and bindings [until they're needed](#delaying-activation): on visibility, user interaction, browser idle time, a media query match, or any DOM or custom event. [Lifecycle hooks](#lifecycle-hooks) and built-in teardown give your code and third-party libraries a clean mount and unmount.
- **Isolated apps.** Create [multiple apps](#multiple-apps) on one page, side by side or nested. Each has its own stores, scopes, [interceptors](#interceptors), and listeners.
- **Wiring in HTML, logic in JavaScript.** [Directive](#directives) values in `data-rz-*` attributes name paths, [triggers](#trigger-grammar), and targets, and are never evaluated as code: Rouse needs no `unsafe-eval` under a strict CSP. Your logic stays in modules you can organize, type, test, and reuse. Attributes and the [JavaScript API](#programmatic-api) share the same engine: start in markup and drop into code where you need it.

## Setup

Install Rouse, create an app, and call `start()` to bind your markup.

### Install

Rouse ships as ES modules only, in two builds: a development build that logs `[Rouse]` warnings about authoring mistakes, and a minified production build. Install it with `npm install rousejs`, or import it from a CDN in a `<script type="module">`.

**From npm**, `rousejs` resolves to the minified build. A bundler that sets the `development` condition picks the development build instead—Vite does this in dev, and esbuild needs `--conditions=development`. `rousejs/sync` and `rousejs/sse` resolve the same way.

```bash
npm install rousejs
```

```js
import { rouse } from 'rousejs';
import { sync } from 'rousejs/sync';
import { sse } from 'rousejs/sse';

const app = rouse({ plugins: [sync, sse] });
```

**From a CDN**, you choose the files: `dist/rouse.js` (development) or `dist/rouse.min.js` (production), with `dist/sync[.min].js` and `dist/sse[.min].js` beside them. Pin one exact version in every URL, and load core and its plugins from the same version and build. An import map keeps those URLs in one place:

```html
<script type="importmap">
  {
    "imports": {
      "rousejs": "https://cdn.jsdelivr.net/npm/rousejs@0.19.0/dist/rouse.min.js",
      "rousejs/sync": "https://cdn.jsdelivr.net/npm/rousejs@0.19.0/dist/sync.min.js"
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

### Create and start an app

An app owns one region of your page, the whole document by default. Setting one up takes three steps: create it, register what your markup and requests will need (such as [scopes](#scopes) and [stores](#stores)), then start it. `start()` scans the app region and binds every directive it finds.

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

Order matters because registration isn't retroactive. A scope or store registered after `start()` applies only to DOM scanned afterward, and a late interceptor or listener misses requests and events that already happened, such as a request from a `ready` trigger. A `<script data-rz-store>` store is the reverse case: it doesn't exist until `start()`. Code that runs earlier can't read it.

After the first scan, Rouse watches for added and removed nodes—HTML you insert later is bound automatically. A node moved within the app isn't torn down: scopes keep their state, `ready` triggers don't fire again, and bindings follow the scope the node lands in. That continues until `destroy()`, which tears down scopes and bindings, removes `app.on` listeners, and aborts in-flight requests. A destroyed app can't start again.

Rouse doesn't watch attributes. Adding, changing, or removing a directive attribute on an element already in the page does nothing until you replace the element. The exception is the attributes that configure a request: `rz-send`, `rz-place`, `rz-deposit`, `rz-indicator`, and `rz-disable`, plus `rz-headers` and `rz-request` on a fetch trigger. Rouse reads those fresh for every request, so you can change them between requests. A link's `href` and a form's `action` are also read on every request. To send later requests somewhere else, change those, with `rz-attr` for example, rather than the `rz-fetch` value.

### Plugins

Store sync and server-sent events are packaged as opt-in plugins. Core never loads them automatically—you pass them explicitly into `rouse({ plugins: [...] })` for each app instance that needs them.

| Plugin | Import | Adds |
| --- | --- | --- |
| `sync` | `import { sync } from 'rousejs/sync'` | `rz-push`, `rz-pull`, `@store::status`, a store endpoint and request options (`app.store()` config, `data-rz-store="name: /url"`, `rz-headers` and `rz-request` on a store script), and `app.stores` `status`, `isDirty`, `baseline`, `config`, `push`, `pull`, `revert`, `commit` |
| `sse` | `import { sse } from 'rousejs/sse'` | `rz-sse`, `rz-close`, the `sse-[name]` trigger, `app.sse()` |

Each app installs its own plugins. Passing one to an app adds nothing to any other on the same page. A plugin also has to come from the same version as core, or `rouse()` throws before the app claims its root. In TypeScript, the plugin's options and methods don't exist until its module is imported. Without its plugin, the markup does nothing, and calling `app.sse()` or a plugin's `app.stores` methods throws.

### Config options

Options passed to `rouse()` are optional and become read-only once the app is created:

| Config key | Default | Meaning |
| --- | --- | --- |
| `root` | `document.documentElement` | Element or selector the app owns; see [Multiple apps](#multiple-apps) |
| `baseUrl` | `''` | Base for relative URLs in `rz-fetch`, `app.fetch`, and the plugins' sync and stream URLs |
| `headers` | `{}` | Sent with every fetch, push, and pull; a `null` value removes a header |
| `credentials` | browser's (`same-origin`) | `fetch` `credentials` for every fetch, push, and pull |
| `timeout` | `0` (none) | Aborts a fetch, push, or pull after this many ms; a per-request `timeout` overrides it |
| `wake` | `ready` | Default scope activation; `rz-wake` overrides it per scope |
| `plugins` | `[]` | Plugins to install; see [Plugins](#plugins) |

`baseUrl` acts like a directory rather than a string prefix. With `baseUrl: '/api'`, `users` requests `/api/users`, but a leading slash replaces the base path: `/users` requests `/users`. A full `http(s)` URL ignores the base.

Streams are configured separately: `headers`, `credentials`, and `timeout` don't apply to `rz-sse` or `app.sse()`. See [Server-sent events](#server-sent-events).

## Syntax

Rouse markup is plain HTML. Directives are ordinary `data-*` attributes with an `rz-` prefix. Any server template that can write an attribute can write Rouse. These docs shorten the names to `rz-on` and `rz-scope`, but in your markup write `data-rz-on` and `data-rz-scope`, since the short spelling is ignored.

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

### Addressing

A bare path reads from the nearest scope. Add a prefix to look elsewhere: `@` for a store, or `~` for the item being rendered. Paths use dot notation, for arrays too: `user.name`, `@names.list.0`. Bracket syntax isn't supported: write `list.0`, not `list[0]`.

| Form | Resolves to | Example |
| --- | --- | --- |
| Bare path | A key on the nearest enclosing `data-rz-scope` | `count`, `user.name` |
| `@name` | A store | `@cart` |
| `@name.path` | A field in a store | `@cart.items` |
| `@name::status` *sync* | The store's read-only sync status | `@cart::status.syncing` |
| `~item` | The current `rz-render` item | `~item` |
| `~item.path` | A field on the current item | `~item.title` |
| `~item::index`, `~item::position` | The item's zero-based and one-based position | `~item::position` |

### Writing directive values

Because a value only names things, there's no room for expressions, interpolation, or call arguments. `save(1)` looks for a key literally named `save(1)` and matches nothing. Define a getter or method in JavaScript and refer to it by name. When a method needs a parameter from the markup, put it in an ordinary `data-*` attribute:

```html
<button data-rz-on="click: archive" data-id="7">Archive</button>
```

A handler reads it from `el.dataset`, on the element carrying the directive. A scope setup reads `host.dataset`, from the `rz-scope` element.

Many directives accept a list of `key: value` pairs, and the separators are strict: pairs split on a comma plus whitespace (`, `), and a key splits from its value on a colon plus whitespace (`: `). If your text contains a separator, quote it, as in `data-rz-style="'color: red': hasError"`. Separators inside brackets, such as in inline JSON, are already safe. `rz-disable` and `rz-indicator` are the exception: each reads its whole value as one selector list: `data-rz-disable="#e1, #e2"` works as written.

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
| `rz-style` | Toggles a quoted declaration, or sets one property by its CSS name, such as `background-color`. A `null` value removes the property. A path on its own writes a declaration string, or an object whose camelCase keys become CSS names (`{ backgroundColor: 'red' }`) | `data-rz-style="'color: red; font-weight: bold': hasError, background: @theme.color"` |
| `rz-model` | Two-way binds a form control or `contenteditable`. See below for value types and default triggers | `data-rz-model="query"`, `data-rz-model="value-changed: @names.list.0"` |
| `rz-on` | Calls a method on the scope, a store, or `~item` when a trigger fires | `data-rz-on="click: save, submit: @cart.checkout"` |
| `rz-render` | On a `<template>`, or a `<defs>` inside `<svg>`: renders an array (per item), number (n copies), object (once), or boolean (if). See [Render](#render) | `<template data-rz-render="@todos.items">`, `<defs data-rz-render="routes">` |
| `rz-key` | Gives list items a stable identity. Add it when a list reorders or refetches | `data-rz-key="id"` |
| `rz-fetch` | Sends a request on a trigger. The value is `[METHOD] URL`, and either part is optional. See [URL and method](#url-and-method) | `data-rz-fetch="click: POST /todos"` |
| `rz-send` | Chooses a fetch's payload: scope paths, `@store` or `@store.field`, `~item` or `~item.field`, inline JSON, and `selector: <css>` | `data-rz-send='query, @filters, {"page": 2}'` |
| `rz-headers` | Sets headers for a fetch, or on a store script for its sync, as `key: value` pairs or an inline JSON object. `null` removes one | `data-rz-headers="X-Tenant: 42"` |
| `rz-request` | Sets options for a fetch, or on a store script for its sync: `timeout`, `abort-key`, `credentials`, `keepalive`, `redirect`, `cache` | `data-rz-request="timeout: 5s, keepalive"` |
| `rz-indicator` | Names the elements that get the `rouse-request` class while in flight. Default: the triggering element. `null` means none | `data-rz-indicator="#spinner"` |
| `rz-disable` | Disables elements while in flight. An empty value means this element. A `<form>` can't be disabled. Name its `<fieldset>` instead | `data-rz-disable` |
| `rz-place` | Places an HTML response: `position: selector`, a selector, a position, or `null` for nowhere. A comma and a space start another placement. Quote a selector list to keep it together: `beforeend: '#log, #status'`. Default: this element's `innerHTML` | `data-rz-place="beforeend: #log"` |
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

`rz-model` writes only to a key that already exists, and never creates one. On a store declared as `{}`, `data-rz-model="@user.name"` warns and writes nothing. Declare every field it writes in the initial state, even as `''` or `null`. On one element, `rz-model` writes before an `rz-on` handler for the same event runs. The handler therefore reads the new value, unless `debounce` or `throttle` delays the write.

## Trigger grammar

Rouse doesn't guess when something should happen. Every event-driven directive spells out its triggers, and one grammar covers all of them: DOM events, timers, viewport and media changes, store edits, and server events. Whatever the source, it reads `when: what`. `rz-on`, `rz-fetch`, `rz-push`, `rz-pull`, `rz-sse`, and `rz-model` all take it. `rz-model` is the one that can also infer its trigger from the element type, since the type decides when a value changes.

```html
<!-- Call save on click -->
<button data-rz-on="click: save">Save</button>

<!-- Call search 400 ms after typing stops; a | starts the modifiers -->
<input data-rz-on="input|debounce-[400ms]: search">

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

A comma and a space separate one pair from the next. Within a pair, triggers separated by spaces share the subject—`data-rz-on="pointerover focusin: preload"` fires on either.

A trigger starts with a name: a built-in [source](#trigger-sources) such as `ready` or `edit-[@cart]`, or any DOM or custom event. Events include Rouse's lifecycle events (`data-rz-on="rz:fetch:success: stamp"`) and those a server sends with `Rouse-Trigger`. Colons inside event names are safe, because only a colon followed by whitespace ends the trigger. Any trigger works on any directive that takes the grammar. For example:

```html
<ul
  data-rz-fetch="edit-[@filters]|debounce-[400ms]: /search"
  data-rz-send="@filters"
></ul>
```

400 ms after the last edit to the `filters` store, this sends the filters to `/search` and puts the response in the list.

Not every value needs a colon. `rz-model` can take a bare path, and `rz-fetch` can take triggers alone, though only on a link or form, which already names a URL: `data-rz-fetch="click"` on an `<a>` takes it from `href`, and `submit` on a `<form>` from `action` or the submit button's `formaction`. `rz-on`, `rz-sse`, `rz-push`, and `rz-pull` need a subject, and a pair without one warns and binds nothing.

`rz-wake` and `rz-close` are the reverse: they take only space-separated triggers, never a subject. A comma there rejects the whole value with a warning. `rz-wake` then falls back to the app's `wake` default, and `rz-close` never closes the stream.

### Modifiers

After the trigger name, one `|` introduces modifiers, chained with dots, as in `click|once.prevent` or `input|debounce-[400ms]: search`. They filter a trigger, time it, or change where it listens. Some names and modifiers also take an argument in brackets after `-[`, such as `timeout-[5s]`, `media-[(min-width: 640px)]`, `debounce-[400ms]`, or `key-[enter]`. Each takes one argument, and commas inside the brackets are literal data.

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
| `debounce`, `debounce-[wait]` | Fires after events stop for `wait` (default 300 ms). Fires on the trailing edge by default | `input\|debounce-[400ms]` |
| `throttle`, `throttle-[wait]` | Fires at most once per `wait` (default 150 ms). Fires on both edges by default | `scroll\|throttle-[100]` |
| `leading` | Fires on the leading edge. Naming it replaces the timing's default edges: `click\|throttle.leading` fires on the leading edge only | `click\|throttle.leading` |
| `trailing` | Fires on the trailing edge. Naming it replaces the default edges too; name both to get both | `click\|debounce.leading.trailing` |
| `key-[key]` | Matches a `KeyboardEvent.key` in lowercase (`key-[arrowup]`, `key-[/]`), and can repeat. Use `key-[space]` for the spacebar. A literal `[`, `(`, `{`, `"`, or `'` can't be written, and an unbalanced one swallows the rest of the value | `keydown\|key-[enter]` |
| `ctrl`, `alt`, `shift`, `meta` | Require that key held. On a keyboard event, one alone matches nothing. On a mouse event, it filters | `keydown\|ctrl.key-[s]` |
| `loose` | Allows held keys the trigger didn't name | `keydown\|key-[enter].loose` |

Once a trigger names a key or a modifier key, matching is exact. `keydown|key-[enter]` ignores Shift+Enter, so write `keydown|shift.key-[enter]` if that's what you want, while a bare `keydown` sees every key. To react while a modifier key is held, pair `keydown|key-[alt]` with `keyup|key-[alt]`, since modifier keys don't auto-repeat on macOS.

A `wait`, like a source's `delay`, is milliseconds (`400`) or a number with a unit: `ms`, `s`, or `m`. If a `debounce` or `throttle` wait can't be read (`debounce-[4oo]`), Rouse warns and uses the default.

Malformed triggers aren't guessed at. A second `|` (`click|a|b`), an empty segment (`click||once`), or a leading `|` warns and skips the trigger. An unknown modifier is dropped with a dev warning, and the trigger still runs without it: `keydown|enter` fires on every key. An argument on an event that takes none is ignored.

### Links and forms

A trigger on a link's `click` or a form's `submit` competes with the browser's own navigation, and the directive decides which one happens. On `rz-fetch`, `rz-push`, `rz-pull`, and `rz-sse`, the navigation is canceled, since the request takes its place. Any other trigger, `app.on` included, lets the browser navigate unless you add `prevent`, as in `data-rz-on="click|prevent: open"`.

Only those two events count. A `click` on a submit button, which includes any `<button>` in a form without a `type`, is the button's event, not the form's. So the form still submits natively, even when the button has `rz-fetch`. Put `rz-fetch` on the form with `submit`, give the button `type="button"`, or add `prevent`, as in `data-rz-fetch="click|prevent: POST /save"`.

Canceling has two limits. A trigger on `outside`, `window`, `document`, or `root` hears other elements' events and cancels nothing by default. And when a trigger would cancel a link's navigation, it ignores clicks made with Ctrl, Cmd, Shift, or Alt held, leaving the browser to open a new tab or window, or to download. To handle such a click yourself, name the modifier, as in `click|ctrl`.

### Trigger sources

In addition to DOM events, Rouse provides built-in reactive and lifecycle trigger sources:

| Source | Fires | Example |
| --- | --- | --- |
| `ready` | Once the app is up, or immediately for anything bound later | `ready: @cart` |
| `wake` | When the enclosing scope activates (see `rz-wake`), and again on each reconnect. Requires an enclosing scope | `wake: /panel` |
| `timeout-[delay]` | Once, after `delay`. A delay of `0` or less fires on the next task, as `setTimeout` does | `timeout-[5s]` |
| `interval-[delay]` | Every `delay`. A delay of `0` or less warns and never fires | `interval-[30s]` |
| `media-[query]` | When the media query matches, now or later | `media-[(min-width: 640px)]` |
| `intersect`, `intersect-[ratio]` | Each time the element enters the viewport with at least `ratio` visible (0 to 1, default 0) | `intersect-[0.5]\|once` |
| `interact` | On each `pointerover` or `focusin` on the element. Add `once` for the first only | `interact\|once` |
| `idle` | Once, when the browser is idle | `idle` |
| `page-visible`, `page-hidden` | Each time the page is shown or hidden (tab switch, minimize). Neither fires at start; pair with `ready` | `ready page-visible: @feed` |
| `edit-[@store]`, `edit-[@store.key]` | Once for all the writes in a tick, when your code (handlers, effects, timers) or `rz-model` edits the store, or that top-level key. A deeper path such as `@store.a.b` watches its top-level key, `a`. Sync responses, deposits, `update()`, and `revert()` don't count. To follow every change, use `effect` | `edit-[@cart]\|debounce-[400ms]` |
| `sse-[name]` *sse* | On a server-sent event named `name` from this element's stream or its descendants'. Use `sse-[message]` for unnamed messages | `sse-[done]`, `sse-[tick]\|root` |

A built-in source takes its own bracketed argument, but the only modifiers that apply are `once` and the timing ones (`debounce`, `throttle`, `leading`, `trailing`), plus a listen target (`root`, `window`, or `document`) on `sse-[…]`. Any other is ignored without a warning.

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

Writes are synchronous. The DOM updates as soon as you mutate state. An event handler can write and then query an element that `rz-render` just inserted. Writing the value that's already there triggers nothing.

When several writes should land together, wrap them in `batch(fn)`, and the DOM waits until the outermost `batch()` returns. Store operations such as sync responses, deposits, `update()`, and `revert()` already do this for you. Keep `fn` synchronous, since writes after an `await` run unbatched. A throw inside `fn` doesn't undo anything: effects still run for the earlier writes, and the error propagates.

### What stays reactive

Reactivity lives in the proxy and the signal, not in the values you read out of them. Writing `const { name } = form`, or returning `{ count: count() }` from a scope, takes a snapshot that never updates. Return getters instead, plus a setter if `rz-model` needs to write back:

```js
return {
  get count() { return count(); },
  set count(v) { count(v); },
};
```

Because those getters sit on a plain object, they aren't cached and run again on every read. Move expensive work into `computed()`, or into a getter on a `reactive()` object. Getters there are cached computeds, just as they are in stores; keep them pure.

`reactive()` proxies only plain objects and arrays. `Map`, `Set`, `Date`, and class instances come back as they are; changes inside them update nothing. Proxying is lazy, with nested objects becoming reactive on first read, and stable: `reactive(x)` always returns the same proxy, and passing in a proxy returns it unchanged. Arrays behave as you'd expect. Each mutator call (`push`, `splice`, `sort`, …) notifies once, and iteration callbacks (`map`, `find`, `forEach`) receive reactive items.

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

How long an effect lives depends on where you create it. Effects created during scope setup or `connect()` stop with the scope. One created later, in an event handler, in a timer, or after an `await`, is yours to stop, for example with `term.addEventListener('abort', effect(fn))`. An effect created inside another effect stops before the outer one runs again, and when the outer one stops.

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

Set `persist` to `'local'` (`localStorage`) or `'session'` (`sessionStorage`), and give it a `persistKey`, which is used verbatim as the storage key. The two go together, and passing only one throws. Web Storage is shared across your entire origin. Choose a key that's stable across loads and unique to this state, like `'myapp:game'`. Two live owners of one key on the same page log a dev warning.

Only an object's first `reactive()` call reads these options. Passing them on a later call, with an existing proxy, or with a non-plain value (a primitive, class instance, or `Map`) logs a dev warning and persists nothing.

#### Restoring

Restoring fires no effects, because it happens before anything observes the state. What you end up with depends on what was saved:

- **Nothing:** your initial value stays.
- **An object:** its top-level fields replace yours. A top-level field you add later keeps its default, but a saved nested object replaces your whole nested object. Getters and methods are never overwritten.
- **An array:** it replaces your initial one.
- **Corrupt data or the wrong type:** your initial value stays, and Rouse logs an error.

#### Saving

Rouse saves once right away, then after a change at any depth. It writes the data fields as JSON, once per task, so a handler that makes several writes triggers one storage write. Because of that first save, changing a default later doesn't reach returning visitors. Getters and methods are never saved and never trigger a save. If storage is blocked or full, Rouse logs an error and tries again on later changes. Restore and save errors are logged in production too.

A persisted store saves until you call `app.stores.remove()` or `app.destroy()`, wherever you created it. A `reactive()` object lasts as long as an `effect` created in the same place would: it stops with the scope when created during setup or `connect()`, and otherwise runs for the life of the page. A pending save is written as saving stops.

Rouse never deletes storage entries; clear one yourself when you're done with it:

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
    const { data, error } = await app.fetch('/search', {
      params: { q: state.query },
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
  <!--
  Typing writes state.query; run fires 400 ms after typing stops.
  Escape anywhere clears.
  -->
  <input 
    data-rz-model="state.query"
    data-rz-on="input|debounce-[400ms]: run, keydown|window.key-[escape]: clear"
  >
  <ul>
    <!-- One <li> per result, matched by id across re-renders -->
    <template data-rz-render="state.results" data-rz-key="id">
      <li>
        <span data-rz-text="~item::position"></span>.
        <span data-rz-text="~item.title"></span>
        <button data-rz-on="click: remove">x</button>
      </li>
    </template>
  </ul>
</div>
```

The object a setup returns is a plain API rather than reactive state. Reassigning one of its keys updates nothing. Anything that changes belongs in `reactive()` state or a `signal` (see [Reactivity](#reactivity)).

Each scope also keeps to itself. A bare path resolves against the nearest enclosing scope and never reaches into an outer one, even when scopes are nested. When two scopes need to cooperate, put the shared state or methods in a store, or send a DOM event with `dispatch(el, 'name', detail)` from `rousejs`. The event bubbles to the app root, where a scope that isn't an ancestor of `el` can hear it with the `root` modifier, as in `data-rz-on="name|root: handler"`, or with `app.on`.

### Delaying activation

By default, a scope activates once the app is up. To hold one back until something happens, add `rz-wake` with one or more triggers, all of which have to fire:

```html
<section data-rz-scope="comments" data-rz-wake="intersect">
```

Until then, setup hasn't run and the scope's directives aren't bound, and a host removed while waiting never runs setup. Network directives are the exception. `rz-fetch`, `rz-pull`, `rz-push`, and `rz-sse` inside it listen from page load, so a `ready` trigger doesn't wait for the scope. Use the `wake` trigger instead, as in `data-rz-sse="wake: /events"`. The app's `wake` config option changes the default for every scope.

### Setup context

The setup function receives one argument, `{ host, app, term, scan }` (`ScopeCtx`).

| Member | Is | Use it to |
| --- | --- | --- |
| `host` | The `rz-scope` element | Read `host.dataset` parameters, or target `app.on(host, …)` |
| `app` | The app the scope is mounted in | Call `app.fetch`, `app.on`, `app.stores`, … |
| `term` | An `AbortSignal`, aborted on teardown | Pass `signal: term` to `app.on`, `app.fetch`, `app.sse`, and `app.interceptor` so they end with the scope |
| `scan(node)` | A function | Bind a subtree you inserted right away. Safe to repeat |

Rouse binds inserted markup on its own, on the next observer pass. `scan` brings that forward for the directives that show state or call methods, such as `rz-text`, `rz-model`, and `rz-on`, while network directives such as `rz-fetch` and nested scopes still wait for the pass. It reaches only this scope's region. Calling it during setup does nothing, since Rouse binds the whole region as soon as setup returns.

### Handler context

Methods called from directives receive `{ el, e, render }` (`HandlerCtx`).

| Member | Is |
| --- | --- |
| `el` | The element the directive is bound to |
| `e` | The triggering event. For a function called by a binding (`rz-text`, `rz-attr`, …), a synthetic `CustomEvent` |
| `render` | `{ item, index }` of the enclosing `rz-render` instance. Both are `null` outside one |

Inside a method, `this` is the object that holds it, as in any JS method call: the scope for `save`, `actions` for `actions.save`, the store for `@cart.clear`, and the item for `~item.toggle`. Because `rz-on` resolves its path on each trigger, a keyed `rz-render` instance always calls the method on its current item. The path must already name a function when `rz-on` binds, though. If it doesn't, `rz-on` warns and attaches no triggers, and a function assigned to that path later never gets called. Display bindings call functions the same way, so when a path in `rz-text`, `rz-attr`, or a similar directive names a function, Rouse calls it and writes the return value.

When a method throws or its promise rejects, Rouse logs the error, in production too, and doesn't rethrow it. The trigger keeps working, and a binding whose function throws writes `undefined`. To react to a failure, catch it inside the method.

### Lifecycle hooks

`connect()` and `disconnect()` are optional methods on the returned object. Both are called with `this` as that object, and with no arguments.

| Hook | Runs | Order |
| --- | --- | --- |
| `connect()` | Once per instance, after the region's directives bind | setup -> bind -> `connect()` -> `rz:scope:connect` |
| `disconnect()` | On teardown: the host is removed or moves to another app, or `app.destroy()` | `term` aborts -> bindings detach -> `disconnect()` -> `rz:scope:disconnect` |

Setup runs before any directive binds. Work that needs bound DOM, such as measuring, focusing, or mounting a third-party widget, belongs in `connect()`. If either hook throws, Rouse logs the error and still completes the mount or teardown.

For cleanup, reach for `signal: term` first, since teardown aborts it even when setup failed partway. Keep `disconnect()` for undo work `term` can't reach, such as a widget's own `destroy()`.

Moving the host within the app keeps the instance, so setup and hooks don't run again. Moving the host into another app—or reinserting it after an `await` or in a later event—tears it down and runs setup again.

## Stores

Stores hold shared, app-wide state—anything that needs to outlive a single region of the page, sync with your server, or expose shared behavior across components. Any directive in your app can reach a store by prefixing its name with `@` (`@cart.items`, `click: @ui.openMenu`).

Under the hood, a store is a single reactive object containing plain data, getters, and methods where `this` is the store, as in any JS method call. Store getters act as cached computeds, so keep them pure.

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
app.on({ edit: 'cart' }, () => app.stores.push('cart'), { debounce: 400 });
```

Using `url`, `app.stores.push()`, and the `edit`-to-push pattern requires the [sync plugin](#plugins). If you prefer keeping things declarative, you can define the store and its endpoint in a `<script>` tag and let `rz-push` handle saving on edit or click. The markup can also follow the sync through `@user::status`, a read-only [status object](#store-status) the plugin keeps for each store:

```html
<!-- Autosaves 400 ms after the last edit; the button saves on demand -->
<script
  type="application/json"
  data-rz-store="user: /api/user"
  data-rz-push="edit-[@user]|debounce-[400ms]: @user"
>{ "name": "Ada" }</script>

<input data-rz-model="@user.name">
<button
  data-rz-push="click: @user"
  data-rz-attr="disabled: @user::status.syncing"
>Save</button>
<span data-rz-class="unsaved: @user::status.dirty">Unsaved changes</span>
```

### Store shape and options

`app.store(name, data, config?)` returns the reactive store itself, the exact same reference as `app.stores.get(name)`, and throws if the name is taken. Keep dots out of the name. Markup and `edit` triggers read a dot as a path, so `@a.b` means field `b` of store `a`, and a store named `a.b` is reachable only through `app.stores`. With the sync plugin enabled, `config` accepts `url` along with standard request options like `headers`, `timeout`, and `credentials`.

The root state must be a plain object, so passing an array, class instance, `Map`, or `Date` throws. Server responses and deposits change data fields only, which leaves getters and methods as you defined them. Getters and methods stay local during a sync too, since only JSON-serializable data goes over the wire. A value with a `toJSON()` method serializes as its return value (a `Date` becomes an ISO string), while other non-plain objects such as `Map` or `Set` serialize as `{}`.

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

The store outlives its script. Removing the `<script>` tag doesn't delete it, since only `app.stores.remove(name)` does that. Directives bind to the store rather than the element. `@cart` bindings keep working across a re-declaration. A second `<script>` with the same name is ignored with a dev warning if the original is still on the page, or if `app.store()` created the store.

### Persisted stores

Pass `persist` and `persistKey` in `config` to back a store with Web Storage (see [Persistence](#persistence)). Calling `app.stores.remove()` or `app.destroy()` stops future saves without wiping the stored entry. A store declared in markup (`<script data-rz-store>`) can't be persisted.

A persisted store can't also have an endpoint. With sync, combining `persist` with `url` in `app.store()` or `app.stores.config()` throws, because the server and the saved copy would both claim the state on load. You can still run a one-off sync by passing a URL:

```js
app.stores.pull('prefs', { url: '/api/prefs' });
```

The pull keeps edits made since the page loaded, as any pull does, and its result is saved. Edits restored from storage count as synced, though, and the pull replaces them.

### Store sync

With the [sync plugin](#plugins), any store configured with an endpoint syncs as a whole unit. **Pushing** (`rz-push`, `app.stores.push`) sends the store as a `PATCH` request with `Content-Type: application/merge-patch+json`, while **pulling** (`rz-pull`, `app.stores.pull`) refreshes it via `GET`.

A push or pull from an `rz-push` or `rz-pull` element reads `rz-indicator` and `rz-disable` from that element, as a fetch does. One started from code, such as `app.stores.push()`, reads them from the store's `<script>` instead. For a store created in JavaScript, which has no script, pass `indicator` in the push or pull options to show one.

Of the `Rouse-*` [response headers](#response-headers), a push or pull honors only `Rouse-Trigger`. Failures are reported as described in [Request errors](#request-errors).

#### What a push sends

The push's `Content-Type` is only a default. A `Content-Type` in the app's `headers`, the store's `rz-headers`, or the push options replaces it. That includes an app-wide `Content-Type` you set for fetches, which changes every push too.

A push carries the whole store, and a server applying it as a merge patch keeps any key the body leaves out. That means a key you `delete` locally stays on the server. The store still reads clean after the push, and the key returns with the next response that includes it, such as a pull. To delete a field on the server, set it to `null`.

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

Edits made while a push or pull is in flight go further. If the response has a JSON body, Rouse skips it whole and fires `rz:store:patch:skipped` instead of `rz:store:patch`. A response with no body, such as a `204`, has nothing to skip, so `rz:store:patch` still fires. Either way, `rz:store:patch:before` fires first, and canceling it suppresses both.

An `rz:store:patch:before` rewrite applies to the store, not to the `revert()` baseline. A key the listener changes or removes reads dirty while the store differs from what the server sent, and the next push sends the store's value.

Unlike a pull, a deposit doesn't protect unsaved edits. `rz-deposit`, `Rouse-Deposit`, stream messages, and `app.stores.deposit()` overwrite them in the keys they carry and mark those keys synced. To keep a user's draft when a live update arrives, drop those keys before they apply:

```js
app.on('rz:store:patch:before', (e) => {
  const { storeName, operation, payload } = e.detail;
  if (operation !== 'sse') {
    return;
  }
  for (const key of Object.keys(payload)) {
    if (app.stores.isDirty(storeName, key)) {
      delete payload[key];
    }
  }
});
```

Stream messages report `'sse'`. A deposit from `app.stores.deposit()` reports `'fetch'` unless you pass `operation: 'sse'`, so by default this listener lets it through.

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
| `lastSync` | Timestamp (`ms`) of the last successful push, applied pull, or deposit, or `0` if none has happened yet |
| `dirty` | `true` whenever the store has local edits the server hasn't confirmed |
| `dirtyRoots` | An object keyed by each dirty top-level property (e.g., `dirtyRoots.items`), rather than an array—use `Object.keys()` to list them |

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
| `deposit(name, payload, options?)` | `boolean` (`false` if missing or canceled) | Merges `payload` using JSON Merge Patch, matching `rz-deposit`. With sync, deposited keys are marked clean while any other unsaved edits stay dirty. `options.operation` (`'fetch'` by default, or `'sse'`) sets `operation` on `rz:store:patch:before` and `rz:store:patch`, while `options.response` reaches only `rz:store:patch`. |
| `config(name, partial)` *sync* | `void` | Merges `partial` into the store's sync options (`url`, `headers`, `timeout`, etc.) one level deep, so a `headers` object replaces every store header set earlier, including the store script's `rz-headers`. Throws if `url` is set on a persisted store. |
| `remove(name)` | `void` | Unregisters the store. Existing JS references continue working locally, but stop syncing and no longer fire `edit` triggers. |

## Render

While most markup comes from the server, dynamic UI often needs to react to client state—like rendering a filtered list, toggling an empty-state message, or repeating SVG paths. `rz-render` handles this by stamping out instances of a `<template>`, or a `<defs>` inside SVG, based on a reactive value. Inside each rendered instance, `~item` points to that instance's value, while bare paths and `@store` paths resolve just as they do outside the template.

```html
<!-- A keyed list from a store; each row reads its item through `~item` -->
<template data-rz-render="@todos.items" data-rz-key="id">
  <li>
    <span data-rz-text="~item::position"></span>.
    <span data-rz-text="~item.title"></span>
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

Reading a field (`~item.field`, or nested like `~item.user.name`) is meant for object items. `~item::index` and `~item::position` work in every mode and are readable anywhere in the instance, but they're read-only metadata rather than item data, so `rz-model` can't write them and `rz-send` doesn't send them. `~item` always means the nearest item, with no way to reach an outer one.

### Keys

`rz-key` on the `<template>` names a field on each item, as a dot path without `~item` (`id`, `user.id`). Instances are matched to items by that value across re-renders. Without it, they're matched by position. DOM state such as focus, input values, or a running transition stays at its index when items reorder. Key any list that reorders, filters, or is refetched.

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

Rouse moves the prototype out of the `<defs>` on mount; no query matches it, and a clone or `outerHTML` of a mounted `<svg>` carries an empty `<defs>` that renders nothing. An `id` in the prototype repeats in every instance, with a dev warning, so keep real definitions (gradients, markers, `<use>` targets) in a separate `<defs>`.

### Selected items

A binding can't compare `~item::index` with a value. To mark selected, expanded, or active items, return a `selection()` from setup. Its item methods take the handler context, so a binding or a handler names them directly.

```js
import { selection } from 'rousejs';

app.scope('todos', ({ app }) => {
  const todos = app.stores.get('todos');
  // Clears when the user picks another filter
  return {
    selected: selection({
      key: 'id',
      clearOn: () => todos.filter,
    }),
  };
});
```

```html
<ul data-rz-scope="todos">
  <!-- `shown` is a store getter that applies `filter` to `items` -->
  <template data-rz-render="@todos.shown" data-rz-key="id">
    <li
      data-rz-class="active: selected.isSelected"
      data-rz-on="click: selected.toggle"
    ></li>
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

## Fetch requests

`rz-fetch` extends what links and forms already do: send the element's data and put the response where it belongs, without a full page reload. A form's `action`, `method`, and `enctype` work as written.

```html
<!-- GET /search?q=…: a field sends its own name and value -->
<input
  name="q"
  data-rz-fetch="input|debounce-[400ms]: /search"
  data-rz-place="#results"
>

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
<form
  action="/avatar"
  method="post"
  enctype="multipart/form-data"
  data-rz-fetch="submit"
>
  <input type="file" name="avatar"><button>Upload</button>
</form>
```

### URL and method

The `rz-fetch` value is `[METHOD] URL`, and either part is optional. URL precedence: button `formaction` -> `rz-fetch` value -> the element's `href` or `action`, so `submit: PUT` keeps the form's `action`. If none of them gives a URL, nothing is sent and Rouse warns. That includes a form with a missing or empty `action`, which the browser would submit to the page's own URL. Method precedence: button `formmethod` -> `rz-fetch` value -> form `method` -> `GET`. No other directive can set the method.

### Payload

The payload is the element's own values plus its `rz-send` sources. GET and HEAD send it as query parameters, replacing any value the URL already has for the same key. Other methods send it as a body, urlencoded unless you [declare another encoding](#body-encoding).

The element's own values depend on what it is:

- **A field** sends `{ name: value }`, and a nameless one sends nothing.
- **A form** sends what native submission would (`FormData`): its enabled fields, form-associated custom elements, `dirname` values, entries a `formdata` listener adds, and the submitter's name and value.
- **A fieldset** sends its enabled native fields only, without form-associated custom elements, `dirname` values, or `formdata` entries. A `selector:` source collects fields the same way.
- **Any other element** has no values of its own, so it sends only its `rz-send` sources.

Each `rz-send` source brings its own keys. A path sends its value under its last segment: `user.name` arrives as `name`. A whole store or item (`@prefs`, `~item`) sends its data fields at the top level, leaving out getters and methods; name a getter directly to send it. A scope object is different: `filters` sends one nested object, which only JSON can carry.

An unset (`undefined`) source sends nothing. Precedence on a shared key: a later `rz-send` source -> an earlier one -> the element's own values.

### Body encoding

A method with a body sends it in the encoding you declare. Precedence: `Content-Type` header (app `headers` or `rz-headers`) -> button `formenctype` -> form `enctype` -> `application/x-www-form-urlencoded`. Rouse never infers it from the payload. A form with a file input needs `enctype="multipart/form-data"`. A `Content-Type` that isn't JSON, urlencoded, or multipart sends a urlencoded body under that type, with a dev warning.

The table shows how each value in the element's payload is sent. GET and HEAD query parameters follow the urlencoded column. An `app.fetch` `body` is [handled separately](#sending-from-javascript).

| Value | JSON | urlencoded | multipart |
| --- | --- | --- | --- |
| String | Kept | Kept | Kept |
| Number, boolean | Kept, typed | String | String |
| Array | Kept | Repeated keys | Repeated keys |
| Nested object | Kept | Dropped, with a dev warning | Dropped, with a dev warning |
| `null`, `undefined` | `null` kept; an `undefined` key is omitted | Dropped | Dropped |
| File | Dropped, with a dev warning. A file input with nothing selected drops silently | Its name, with a dev warning | Sent |

### Sending from JavaScript

`app.fetch` makes the same request from code. Give it a `body` for a method that takes one, or `params` for a query string.

```js
const { data, error } = await app.fetch('/notes', {
  method: 'POST',
  body: { title: 'Groceries' }, // sent as JSON
});

// GET /search?q=rouse&tag=a&tag=b
await app.fetch('/search', {
  params: { q: 'rouse', tag: ['a', 'b'] },
});
```

The body's type decides how it's serialized: an object is sent as JSON, `URLSearchParams` as urlencoded, and strings and native bodies (`FormData`, `Blob`, …) as is. A declared `Content-Type` changes only the header: an object is still sent as JSON. A body on GET or HEAD fails as `INVALID_REQUEST`.

Pass `triggerEl` and the element's data goes along as it would from markup. A `body` replaces that data, and `rz-send` is then ignored with a warning. Every option is listed under [Options for app.fetch](#options-for-app-fetch).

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

A fetch from an element has an abort key: the element's own by default, or a shared one from `rz-request="abort-key: search"` (`abortKey` in `app.fetch`). An `app.fetch` without `triggerEl` has none unless you set it. Keys are scoped to the app. Two apps on one page can use the same key without conflict.

| In flight under the key | A new request under it |
| --- | --- |
| A read (`GET`, `HEAD`, `OPTIONS`, `QUERY`) | Aborts it; the old request fires `:abort` |
| A write (any other method) | Is dropped, with no events |

A newer request never aborts a write, because the server may already have acted on it, and aborting would only discard its response. That covers double submits too: a second click on Save is dropped while the first is in flight. Add [`rz-disable`](#directives) if you also want the button disabled.

The silent drop happens before a request starts. One that reaches a write's key later isn't sent either, but it ends as `CANCELED` and fires `:abort`. That happens when a `:config` listener or `request` interceptor changes its key, or when it's a store pull.

## Server responses

Because the server knows the most about its own response, it gets the last word. It answers a Rouse request with HTML or JSON, and a `Rouse-*` response header overrides what the markup asked for.

```http
HTTP/1.1 200 OK
Content-Type: text/html
Rouse-Place: beforeend: #log
Rouse-Trigger: entry-added

<li>Saved at 10:42</li>
```

`Rouse-Place` appends the HTML to `#log`, and `Rouse-Trigger` dispatches `entry-added` from the trigger once the HTML is in place. A `data-rz-on="entry-added: refresh"` on the trigger or an ancestor hears it. An element elsewhere on the page can listen with the `root` modifier, as in `data-rz-fetch="entry-added|root: /log"`.

The event fires after the response is placed or deposited, just before `:end`, so a listener already sees the new entry in `#log`. Elements in the placed HTML are bound by then and can hear it too, with the `root` modifier. It still fires if a `:before` listener cancels the placement or patch. If the response replaced or removed the trigger, the event fires from its nearest remaining ancestor. A listener on a list still hears a row that deleted itself.

### Response routing

A response's `Content-Type` decides how Rouse parses the body (`data`), and that decides where it goes. These routes apply to a fetch from markup, and to `app.fetch` with `triggerEl`.

| `Content-Type` | `data` | Goes to |
| --- | --- | --- |
| `text/*` or XML, including `text/plain` | A string, handled as HTML | The `rz-place` targets (default: the trigger's `innerHTML`; `data-rz-place="null"` for none) |
| JSON | An object | The `rz-deposit` stores, merged as JSON Merge Patch. Nowhere without `rz-deposit` |
| JSON | An array | Nowhere. Warns if `rz-deposit` names a store |
| JSON | A string, number, or boolean | Nowhere, with a dev warning |
| Anything else, or none | A `Blob` | Nowhere, without a warning |

Because `text/plain` is placed as markup, escape any user input that a plain-text response echoes. Code can also take a response itself, from the `app.fetch` result or `rz:fetch:success`, and merge JSON into a store with `app.stores.deposit(name, data)`.

- **Routing isn't an event.** Stopping an event's propagation can't block placement or deposit, which run right after `:success` or `:error`. To block one, cancel `rz:dom:place:before` or `rz:store:patch:before`.
- **Not routed:** error responses, and an `app.fetch` without `triggerEl`, unless the server sends `Rouse-Place` or `Rouse-Deposit`. See [Request errors](#request-errors) for routing error responses.
- **Empty bodies.** A `204`, `205`, or `Content-Length: 0` response has nothing to route. `Rouse-Place` still applies and places `''`, so a `204` with `Rouse-Place: delete` removes the trigger. An empty HTML response without any of those is an empty string, which clears its target.

### Response headers

Rouse acts on `Rouse-*` response headers only from a same-origin response, judged by the final URL after redirects: the origin it sends `Rouse-Request` to. It ignores them on a cross-origin response and logs a dev warning.

| Header | Effect | Applies to |
| --- | --- | --- |
| `Rouse-Place` | Replaces `rz-place` for this HTML response, same grammar (`beforeend: #log`, `delete`). Beats `rz-place="null"` | fetch |
| `Rouse-Deposit` | Replaces `rz-deposit` for this JSON response (`@results`) | fetch |
| `Rouse-Trigger` | Dispatches one event after `:success`, once the response is placed or deposited. It fires from the trigger, or its nearest remaining ancestor if the response removed it. A comma list isn't split. `detail` is the response | fetch, push *sync*, pull *sync* |
| `Rouse-Redirect` | Navigates the page to the URL after `:end` fires, on a success or error response alike, so every lifecycle listener runs first. The response doesn't route. `http(s)` URLs only, any origin | fetch |
| `Rouse-Replace-Url` | `history.replaceState` to the URL; same origin only. For a history entry, send `Rouse-Redirect` | fetch |

A redirect the browser follows (`3xx`) routes its final response like any other, whatever its origin. Rouse never sees the `3xx` itself, so a server using Post/Redirect/Get has to set `Rouse-*` headers on the response the redirect lands on. To refuse redirects, set `data-rz-request="redirect: error"`, which fails the request with `NETWORK_ERROR`.

## Request errors

A failed request is a result, not an exception. It never rejects: it resolves with `error` set and fires `rz:fetch:error` (`rz:push:error`, `rz:pull:error` for sync). Cancellations fire `:abort` instead, and some requests are dropped with no events; see [Error codes](#error-codes). Error responses skip `rz-place` and `rz-deposit`. A 4xx/5xx body reaches the page only if the server routes it with a header or your code renders it.

### Error codes

`error` is `null` on success, else `{ code, message, body?, parseError?, original? }`. `code` identifies the failure.

| `code` | Means |
| --- | --- |
| HTTP status (number) | Non-2xx response. `body` is the parsed error body; `parseError` is set if it didn't parse |
| `TIMEOUT` | The `timeout` elapsed |
| `CANCELED` | Aborted by a newer request, a signal, or `app.destroy()` (fires `:abort`, not `:error`), or prevented in `:config`. Dropped with no events when the trigger is [disabled](#order-and-guarantees) or removed, or a write in flight holds its abort key |
| `NETWORK_ERROR` | No response, the body failed to download, or a `request` interceptor threw; `original` is the thrown error |
| `PARSE_ERROR` | A 2xx body that couldn't be parsed: malformed JSON, or an event stream (open it with `rz-sse`) |
| `INVALID_REQUEST` | Can't be sent as written: a body on GET or HEAD, a URL that's missing or doesn't resolve, or a body or header that can't be serialized. A bad URL in markup or the `app.fetch` call fires no events |
| `INTERNAL_ERROR` | A `response` or `error` interceptor threw, or Rouse threw unexpectedly |

### Handling strategies

Pick by who owns the error UI. Strategies can be combined: a server-routed form error and an app-wide toast can handle the same response.

| Strategy | Mechanism | Fits |
| --- | --- | --- |
| Server-routed | `Rouse-Place` or `Rouse-Deposit` on a fetch's error response | Server-rendered error HTML, field validation; no client code |
| Trigger-local | `data-rz-on="rz:fetch:error: showError"` on the trigger or an ancestor | One form or widget |
| App-wide | `app.on('rz:fetch:error', fn)` | Toasts and logging for every fetch |
| Interceptor | `app.interceptor('error', fn)` | Normalize, rewrite, or [retry](#retries) every failed fetch, push, and pull. Runs before any error event, and for cancellations too |
| Inline | `const { error } = await app.fetch(…)` | Code that calls `app.fetch` |
| Store sync *sync* | `@name::status.error` (`code` and `message` only), `rz:push:error`, `rz:pull:error` | Failed push or pull |

### Field errors from the server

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

The body merges into the store: a field it leaves out keeps its old message. Send every field on each response, with `""` for the valid ones. Send `Rouse-Deposit` on the success response too, which has to be JSON for the header to apply.

### Handling errors in code

Code can handle the same failures for the whole app: listen for the error event, or rewrite `error` before anything sees it. A fetch's event carries the response itself, while a push or pull's carries `{ storeName, result }`.

```js
// Fetches: data is the parsed error body
app.on('rz:fetch:error', (e) => {
  const { error, data } = e.detail;
  toast(data?.message ?? error.message);
});

// Pushes: the response is under result
app.on('rz:push:error', (e) => {
  const { storeName, result } = e.detail;
  toast(`Couldn't save ${storeName}: ${result.error.message}`);
});

// Interceptor: listeners and app.fetch callers see the returned error
app.interceptor('error', (error) => {
  if (error.code === 'TIMEOUT') {
    error.message = 'The server took too long to respond.';
  }
  return error;
});
```

Error interceptors run for cancellations as well. Check for `CANCELED` before showing a toast or logging from one, or every search that a newer one replaces will report a failure.

### Expired sessions

Answer Rouse requests (`Rouse-Request: true`) with a `401` and `Rouse-Redirect: /login`. A `302` to the login page is followed by the browser and routes the login page into the fetch's target.

A push or pull ignores `Rouse-Redirect`, so send the user to the login page from code. One error interceptor covers fetches and sync alike:

```js
app.interceptor('error', (error) => {
  if (error.code === 401) {
    location.assign('/login');
  }
  return error;
});
```

## Interceptors

Interceptors are the one place to apply a policy to every request: auth, tracing, unwrapping an API envelope. They edit every fetch, push, and pull the app makes. They run in registration order, may be async, and each receives the previous one's result. `rz-sse` doesn't use them.

```js
// Request: add auth for your own server; editing config in place needs no return
app.interceptor('request', async (config) => {
  if (new URL(config.url).origin === location.origin) {
    config.headers.Authorization = `Bearer ${await getToken()}`;
  }
});

// Response: unwrap an envelope before routing; the return replaces data
app.interceptor('response', (data) => data?.result ?? data);

// Error: log every failure; returning nothing keeps the error
app.interceptor('error', (error, config) => {
  if (error.code !== 'CANCELED') {
    logError(config.url, error);
  }
});
```

### Interceptor phases

What each phase receives, when it runs, and what its return does.

| Phase | Function | Runs | Return |
| --- | --- | --- | --- |
| `request` | `(config) => config \| void` | After `:start`, before sending | Optional. An object is merged into the config one level deep, so returned `headers` replace them all |
| `response` | `(data, response, config) => data` | On a 2xx response, before routing | Required. Replaces `data`; returning nothing sets it to `undefined` |
| `error` | `(error, config, { resend, signal }) => error \| void` | On any failure, including HTTP errors, timeouts, and cancellations | Optional. An object replaces `error`, and anything else keeps it. The response from `resend()` ends the request with that response |

A `response` interceptor sees whatever the response parsed to, which includes HTML strings and `null`; pass through what you don't recognize. Don't sanitize HTML there: stream messages and `app.place()` content never reach it. Use [`rz:dom:place:before`](#lifecycle-events) instead.

A throw in a `request` interceptor fails the request as `NETWORK_ERROR`, with the thrown error as `original`, and runs the `error` phase, which can [retry](#retries) it. A throw in a `response` or `error` interceptor fails the request as `INTERNAL_ERROR` without running the `error` phase.

### Editing the request

`config` is the object that's sent: the same one `:config` listeners edit and `response.config` carries, with an absolute `url`. Some of it is settled before a `request` interceptor runs:

- **The body** is already built: a plain object for JSON, `URLSearchParams`, or `FormData`. Changing `Content-Type` doesn't convert it. A push's body is a JSON string, and editing it sends data that Rouse never records as saved.
- **Indicators and `rz-disable`** resolved first, so changing `indicator` or `triggerEl` has no effect. Change these in `:config`.

A `:config` listener runs synchronously, but it can be limited to a subtree, cancel with `preventDefault()`, read `storeName` on a push or pull, and change fields before indicators apply. Use one when you need any of those. Use an interceptor for a policy that covers every request or has to await.

### Lifetime and opting out

`app.interceptor` returns a teardown and takes `{ signal }`. In a scope, pass `signal: term` to remove it with the scope. It still applies to every request in the app, not just the scope's, and each instance of the scope adds its own, so two instances run it twice.

`skipInterceptors: true` in `app.fetch`, `push()`, or `pull()` skips every phase for that call. Markup can't opt out.

### Retries

Rouse never retries a failed request, since only the app knows which requests are safe to send twice. An `error` interceptor retries with the app's policy: `resend()` sends the request again with the same config, and returning its response ends the request with that response. Later `error` interceptors are skipped, since the resent request ran the whole chain. Don't drop a successful response: the request stays failed, with a dev warning.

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
    if (signal.aborted) {
      return resolve();
    }
    const timer = setTimeout(resolve, ms);
    const cancel = () => {
      clearTimeout(timer);
      resolve();
    };
    signal.addEventListener('abort', cancel, { once: true });
  });
}
```

The example skips only `POST`, so it retries a push, which is safe because a push sends the whole store as a merge patch. Add `PATCH` to the check if your own `PATCH` endpoints aren't safe to repeat.

- **The interceptor ends the loop.** A failed resend runs every `error` interceptor again. Cap the attempts, here with a count keyed by `config`.
- **Registration order decides what other interceptors see.** One registered before the retry sees every attempt's failure. One registered after sees only the final failure. It sees nothing if the request is canceled during a backoff, which ends the request without running the `error` phase again.
- **`signal` aborts on cancellation:** the `signal` option, `app.destroy()`, or, for a read, a newer request with the same `abortKey`. A write instead keeps its key through its retries, and the newer request is dropped. On cancellation, `resend()` sends nothing and returns `CANCELED`, which makes the request fire `:abort`. `timeout` doesn't abort `signal`; it applies to each attempt.
- **A `ReadableStream` body can't be resent.** The first attempt consumes it: a resend fails as `NETWORK_ERROR`, which replaces the original error. Send a `Blob` to allow retries.
- **Request interceptors run again on the same config.** Setting a field is safe. Appending to one, such as adding to `config.url`, applies once per attempt.
- **Store sync sees one request.** Edits made during a push's retries go out in one follow-up push, and `rz:push:error` fires only if the last attempt fails. A newer pull cancels an older pull's retries.

However many attempts there are, `:config`, `:start`, the terminal event, `:end`, indicators, `rz-disable`, and a push or pull's `@name::status.syncing` happen once. Request interceptors, the network request, and `response` or `error` interceptors run on every attempt.

## Server-sent events

Requires the [sse plugin](#plugins). Server-sent events let the server send updates without being asked, and a live feed uses the same `rz-place`, `rz-deposit`, and triggers as everything else. `rz-sse` opens an `EventSource`.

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

The example's `rz-pull` also needs the sync plugin, and `@feed` is a store with an endpoint. The server's side of `/events` is in `text/event-stream` format:

```event-stream
data: <li>Build 41 passed</li>

event: stale
data: {}

event: done
data: {}
```

A blank line ends each message, and `event:` names it. Each line of a multi-line HTML fragment needs its own `data:` prefix. A named message needs a `data:` line even when it carries nothing, or the browser drops it.

### Messages

An unnamed message is a payload, routed like a fetch response. A JSON object goes to the element's `rz-deposit` stores, and a JSON array goes nowhere. Anything else is HTML for `rz-place`, which defaults to the element's `innerHTML`; `data-rz-place="null"` opts out. That includes text that starts with `{` but doesn't parse—a truncated JSON message lands in the page as text. A store `<script>` is the exception: it places nothing unless it has `rz-place`, since HTML inside a script would be inert.

A named message is never placed or deposited. It fires `sse-[name]` triggers, which work on any directive that takes a trigger, such as `rz-on`, `rz-fetch`, `rz-pull`, or `rz-close`. A trigger hears the stream on its own element or a descendant; add `|root` to hear every stream in the app. An `rz-on` method reads the message from `e.detail.data`, as in `update({ e })`. It's parsed if it's a JSON object or array, and the raw string otherwise.

From JavaScript, `rz:sse:message` carries `event` (`'message'` when unnamed) and `data`. The browser only delivers a name that something has subscribed to, though, so a listener on its own gets unnamed messages alone. An `sse-[name]` trigger subscribes the name, and so does `app.on`:

```js
app.sse('/events');

app.on({ sse: 'cart-updated' }, (e) => refreshCart(e.detail.data));
```

### Opening and closing

Any trigger opens the stream: `ready`, `wake`, `click`, …. An element carries one stream, and a trigger on a live one does nothing. `app.sse(url, options?)` opens one from JavaScript and returns a close function. Without `triggerEl`, it places and deposits nothing.

Elements and `app.sse` calls on the same URL, with the same `withCredentials` setting, share one connection. Each holds it separately, and the connection ends with the last hold. An element releases its own when `rz-close` fires or the element is removed. An `app.sse` call releases when you call its close function or its `signal` aborts, but not when its `triggerEl` is removed. `app.destroy()` releases them all. A named message arrives once per holder. A `|root` listener runs twice when two elements share a stream.

After a stream is closed by `rz-close`, a prevented `rz:sse:error`, or a rejected connection, the element's next open trigger opens a new one. So does another `rz-sse` element or an `app.sse` call for that URL.

### Reconnecting

The browser reconnects after a dropped connection, and resends `Last-Event-ID` if your messages carried `id:` lines. It also reconnects when the server ends the response on purpose, so a finite stream needs a final message for `rz-close` to hear, like `done` in the example. Each loss fires `rz:sse:error`, and `preventDefault()` closes the stream for every holder instead. A non-200 response, including a `204`, or a wrong `Content-Type` closes it for good.

### Headers and cookies

`EventSource` can't send headers, so `rz-headers`, `rz-request`, interceptors, `rz-indicator`, and the `Rouse-*` response headers don't apply. Same-origin streams send cookies as usual. To send them cross-origin, pass `withCredentials: true` to `app.sse`, or for an `rz-sse` element set `e.detail.config.withCredentials` in an `rz:sse:config` listener.

## Multiple apps

Most pages need only one app. Add another when part of the page has to stay separate, such as a micro-frontend or an embedded widget. Each `rouse({ root })` has its own stores, scopes, interceptors, listeners, plugins, and config. `@cart` in one app never reaches another app's `cart`. A root hosts one app at a time, and after `destroy()` a new app can mount on it.

Apps can nest, as when a widget sits inside a page app on the default `document.documentElement`. The outer app skips the inner app's markup, as long as the inner app exists first:

```js
// The page app owns the whole document
const page = rouse();
page.start();

// Construct first to mark the root, so the page app skips what's inserted
const root = document.createElement('div');
const widget = rouse({ root, baseUrl: '/widget-api' });
widget.store('cart', { items: [] }); // not the page's @cart
document.querySelector('#sidebar').append(root);
widget.start();
```

If the widget's root is already in the server's HTML, construct the widget before you start the page app. Otherwise the outer app binds that markup first, and any request made from it uses the outer app's config. A nested app constructed later takes the markup over, tearing down the outer app's bindings and scopes there along with their state.

Because separate apps still share the page, a few things cross between them:

- **Events bubble across roots.** An outer `app.on('rz:fetch:success', …)` or `sse-[name]|root` also hears the inner app's. To handle only your own app's events, check `e.target.closest('[data-rouse-app]') === app.root`.
- **Selectors reach into nested apps.** `rz-place`, `rz-indicator`, `rz-disable`, `rz-send`, and `app.place()` match anything under `app.root`; keep an outer app's selectors specific.
- **Storage and streams are page-wide.** Stores with the same `persistKey` overwrite each other's saved data, and only a dev warning says so. Streams to the same URL share one connection.

## Programmatic API

Markup covers the common cases, and JavaScript picks up the rest. The app that `rouse()` returns sends requests, listens for events, places HTML, and opens streams from code, and the package exports the reactivity helpers that scopes are built from.

```js
// Request through the app's config and interceptors; never rejects
const { data, error } = await app.fetch('/api/user', { timeout: 5000 });

// Listen the way a markup trigger does: keyup|ctrl.key-[arrowup]
app.on('keyup', bump, { ctrl: true, key: 'ArrowUp' });

// Insert HTML the way rz-place would
app.place('#log', '<li>Done</li>', { position: 'beforeend' });

// With the sse plugin: open a stream that places messages by feed's rz-place
const close = app.sse('/events', { triggerEl: feed });
```

### App members

Methods and properties on the app that `rouse()` returns.

| Member | Returns | Notes |
| --- | --- | --- |
| `app.scope(name, setup)` | The app | Registers a scope, so calls chain. Register before the markup that names it is scanned. Reusing a name replaces the setup, with a dev warning |
| `app.store(name, data, config?)` | The store | Creates an app-wide store. Throws if the name is taken, `data` isn't a plain object, or `config` is invalid. See [Stores](#stores) |
| `app.start()` | | Scans and binds the root. Calling it again, or after `destroy()`, warns and does nothing |
| `app.destroy()` | | Unbinds everything, fires `rz:app:destroy`, and ends every listener, stream, and request. It's final, and does nothing before `start()` |
| `app.fetch(url, options?)` | A promise of `{ data, error, status, headers, response, config }` | Sends a request through the app's config and interceptors, and never rejects. See [Options for app.fetch](#options-for-app-fetch) |
| `app.on([target,] event, callback, options?)` | A teardown function | Listens until the app is destroyed or `options.signal` aborts. See [Listening from JavaScript](#listening-from-javascript) |
| `app.place(target, html, options?)` | `true` if anything was placed | Inserts HTML the way `rz-place` does, without sanitizing it. `target` is an element, or a selector that matches every element within the app root. `options.position` is `innerHTML` (default), `outerHTML`, `beforebegin`, `afterbegin`, `beforeend`, `afterend`, or `delete`. Case doesn't matter, here or in `rz-place` and `Rouse-Place`. An unknown position warns and places nothing |
| `app.sse(url, options?)` *sse* | A close function | Opens a stream, or joins one already open at that URL. Options: `triggerEl`, `withCredentials`, `signal`. Without `triggerEl`, nothing is placed or deposited; listen for `rz:sse:message`. Call the close function, abort `signal`, or destroy the app to end it, since removing `triggerEl` doesn't |
| `app.interceptor(phase, fn, options?)` | A teardown function | Adds an interceptor for the `'request'`, `'response'`, or `'error'` phase. See [Interceptors](#interceptors) |
| `app.stores` | The store manager | Reads, syncs, and manages stores by name. See [Store manager methods](#store-manager-methods) |
| `app.root` | The root element | Resolved from `config.root` at creation. Every event bubbles to it, and `app.on` listens on it by default |
| `app.config` | The resolved config | Read-only. Per-request options go in `rz-request`, `app.fetch` options, or a `request` interceptor |
| `app.isReady` | A boolean | `true` once `rz:app:ready` has fired, on the frame after the first scan. From then on, a `ready` trigger fires immediately |

### Options for `app.fetch`

`app.fetch` takes `method`, `body`, `headers`, `params`, `timeout`, `abortKey`, `signal`, `indicator`, `triggerEl`, `submitter`, `skipInterceptors`, and any other `RequestInit` field. [Sending from JavaScript](#sending-from-javascript) covers how a `body` is encoded.

`triggerEl` ties the request to an element, whose data, headers, request options, `rz-place`, and `rz-deposit` apply as they would from markup. On a form, `submitter` adds the pressed button's name and value and honors its `form*` attributes. A disabled or removed `triggerEl` drops the request, which resolves as `CANCELED`. Without a `triggerEl`, Rouse reads nothing from the DOM, fires events from `app.root`, shows no indicator unless you pass `indicator`, and routes nothing unless the server sends `Rouse-Place` or `Rouse-Deposit`.

The method comes from the `method` option and defaults to `GET`. With a form `triggerEl`, precedence is button `formmethod` -> `method` option -> form `method` -> `GET`.

### Listening from JavaScript

`app.on` listens on `app.root` unless you pass a target first, such as an element or `window`. A target that can't listen, such as the `null` from a missed `querySelector`, throws. The event is one DOM or custom event name, or a [trigger source](#trigger-sources). A source that can go without an argument, such as `ready`, `idle`, or `intersect`, can be passed by name alone, as in `app.on('ready', init)`. A source with an argument is written as a one-key object, such as `{ interval: '10s' }`.

Modifiers go in the options, never in the name. Each keeps its markup name, with `stop-immediate` spelled `stopImmediate`. `window`, `document`, and `root` become `listenOn`, and a bracketed argument becomes the option's value, as in `key: 'escape'` or `debounce: '300ms'` (`true` for the default wait).

```js
// keydown|window.key-[escape]
app.on('keydown', dismiss, { listenOn: 'window', key: 'escape' });

// input|debounce-[400ms].stop-immediate
app.on('input', search, { debounce: '400ms', stopImmediate: true });

// media-[(min-width: 640px)]|once
app.on({ media: '(min-width: 640px)' }, expand, { once: true });

// edit-[@cart.items], without the @
app.on({ edit: 'cart.items' }, save);
```

The callback receives the event, and can also be an object with a `handleEvent` method, as with `addEventListener`. A trigger source that fires without an event, such as `interval` or `edit`, passes a `CustomEvent` whose `target` is `null`.

### Package exports

Named exports from `rousejs`. The plugins ship separately, as `sync` from `rousejs/sync` and `sse` from `rousejs/sse`.

| Export | Returns | Notes |
| --- | --- | --- |
| `rouse(config?)` | An app (`RouseApp`) | Also the default export. A second app on the same root throws. `new RouseApp(config)` does the same |
| `signal(value)` | A signal: `s()` reads, `s(v)` writes | See [Reactivity API](#reactivity-api) |
| `computed(fn)` | A cached derived value, read as `c()` | See [Reactivity API](#reactivity-api) |
| `effect(fn)`, `effect(compute, apply, options?)` | A stop function | See [Reactivity API](#reactivity-api) |
| `reactive(object, options?)` | A deep proxy of a plain object or array | See [Reactivity API](#reactivity-api) |
| `batch(fn)` | `fn`'s result | See [Reactivity API](#reactivity-api) |
| `selection(options?)` | A selection (`Selection`) | See [Selected items](#selected-items) |
| `dispatch(el, name, detail?, init?)` | The `CustomEvent` | Dispatches a bubbling event from `el`, cancelable only if `init` says so. Use it to signal between nested scopes |

## Lifecycle events

Rouse reports app, scope, request, store, placement, and stream activity as ordinary DOM events named `rz:*`. Local edits and `update()` fire none. Listen with `app.on`, or use one as a trigger in markup, as in `data-rz-on="rz:store:patch|root: refresh"`. A trigger hears only events from its own element or below; add `|root` for an event that fires elsewhere, such as a store patch.

```js
// Report failed requests from anywhere in the app
app.on('rz:fetch:error', (e) => toast(`Request failed: ${e.detail.error.code}`));

// Add a header to fetches from one form; config is the object that gets sent
app.on(form, 'rz:fetch:config', (e) => {
  e.detail.config.headers['X-Form'] = form.id;
});

// Cancelable: keep an empty response from blanking its target
app.on('rz:dom:place:before', (e) => {
  const { position, payload } = e.detail;
  if (position !== 'delete' && !payload.trim()) {
    e.preventDefault();
  }
});
```

### All lifecycle events

Every `rz:*` event, when it fires, and its `detail`. The `rz:push:*` and `rz:pull:*` events need the [sync plugin](#plugins), and the `rz:sse:*` events need the [sse plugin](#plugins).

| Event | When | Detail |
| --- | --- | --- |
| `rz:app:start` | `start()` begins, before the scan | `{ app }` |
| `rz:app:ready` | The frame after the first scan | `{ app }` |
| `rz:app:destroy` | `destroy()` | `{ app }` |
| `rz:scope:connect` | Bindings attached, after `rz-wake`. Not fired when setup throws | `{ instance, host }` |
| `rz:scope:disconnect` | Bindings detached; fires once for each `connect`. `instance` is for recognizing the scope, not calling it | `{ instance, host }` |
| `rz:fetch:config`<br>`rz:push:config`<br>`rz:pull:config` | Before sending. **Cancelable**: prevented, nothing else fires. Edit `config` in place (absolute `url`, `method`, `headers`); it's the object sent | `{ config }`; push/pull add `storeName` |
| `rz:fetch:start`<br>`rz:push:start`<br>`rz:pull:start` | Indicators applied. Request interceptors run and the request is sent next | as `:config` |
| `rz:fetch:success`<br>`rz:push:success`<br>`rz:pull:success` | A 2xx response that parsed and passed the `response` interceptors. Exactly one of `:success`, `:error`, `:abort` fires | Fetch: the response `{ data, error, status, headers, response, config }`. Push/pull: `{ storeName, result }` |
| `rz:fetch:error`<br>`rz:push:error`<br>`rz:pull:error` | Any other failure, including an error status, network failure, timeout, unparseable body, or throwing interceptor. See [Error codes](#error-codes) | as `:success` |
| `rz:fetch:abort`<br>`rz:push:abort`<br>`rz:pull:abort` | Canceled by a newer request, a `signal`, `app.destroy()`, or a write that holds its `abortKey` ([Overlapping requests](#overlapping-requests)) | as `:config` |
| `rz:fetch:end`<br>`rz:push:end`<br>`rz:pull:end` | Always last | as `:config` |
| `rz:store:patch:before` | Before a payload is applied. **Cancelable**; `payload` can be rewritten | `{ storeName, operation, data, payload }` |
| `rz:store:patch` | Payload applied | `{ storeName, operation, data, payload, response }` |
| `rz:store:patch:skipped` | An edit made during the request kept the response from applying. A deposit never skips | `{ storeName, operation, localData, serverData, response }` |
| `rz:dom:place:before` | Before placing. **Cancelable**; `payload` can be rewritten | `{ target, position, payload, source }` |
| `rz:dom:place` | Placed | `{ target, position, payload, source }` |
| `rz:sse:config` | Before each `rz-sse` element or `app.sse` call opens or joins a stream, but not on reconnects. **Cancelable**; edit `config` in place | `{ config }` |
| `rz:sse:open` | Each successful (re)connection, and when an element or call joins an open stream | `{ config }` |
| `rz:sse:message` | Every unnamed message, after it's placed or deposited, and each named message that a trigger subscribes to | `{ config, event, data, raw, lastEventId }` |
| `rz:sse:error` | Connection lost or rejected. **Cancelable**: prevented, no reconnect. A rejected connection (non-200 or wrong content type) never reconnects | `{ config, attempt }` |
| `rz:sse:close` | An element or call stops receiving the stream. `reason` is `'teardown'` (element removed, app destroyed, or `signal` aborted), `'released'` (`rz-close` or the closer), `'canceled'` (a prevented `:error`), or `'failed'` (rejected connection) | `{ config, reason }` |

### Event origins

Every event bubbles to `app.root`. Each fires from the element it describes. Once that element has left `app.root`, removed or moved into another app, the event fires from `app.root` instead, and the field in the last column names the element.

| Category | Events | Fires from | Identified by |
| --- | --- | --- | --- |
| App | `rz:app:*` | `app.root` | |
| Scope | `rz:scope:*` | The scope's host | `host` |
| Request (a network operation) | `rz:fetch:*`, `rz:push:*`, `rz:pull:*` | The trigger element. Without one, push and pull use the store's script; otherwise `app.root` | `config.triggerEl` (`result.config.triggerEl` on push/pull `:success` / `:error`); push/pull also `storeName` |
| Destination (what a response changes) | `rz:store:patch*`, `rz:dom:place*` | The store's script (else `app.root`), or the placement target (its parent for `outerHTML` / `delete`) | `storeName`, `target` |
| Connection (a stream) | `rz:sse:*` | The `rz-sse` element or `app.sse`'s `triggerEl`, else `app.root` | `config.triggerEl` |

On a destination event, `operation` (store patches) or `source` (placements) names the cause.

### Order and guarantees

A request that gets past `:config` fires `:start`, then exactly one of `:success`, `:error`, or `:abort`, then `:end`. Its outcome fires before any destination event, so `rz:push:success` comes before `rz:store:patch:before`. `:config`, `:start`, `:abort`, and `:end` carry the same `config` object, which only `:config` listeners edit. The others type it read-only. A stream has no `:end`, since one connection delivers many messages.

Only real network operations fire request events. `update()` fires none, and neither does a trigger that's disconnected, disabled, or dropped because a write is in flight. A trigger counts as disabled when it matches `:disabled` (which includes a control inside a disabled `<fieldset>`), has a `disabled` attribute on any element, such as `<a disabled>`, or has `aria-disabled="true"`. While a store is syncing, an `rz-pull` trigger is also dropped, and a push waits, firing its events only if it's sent. `app.stores.pull()` during a push is dropped too.

Destination events have no `:error`, because request events report failures. A patch event doesn't mean a value changed: a push answered with `204` still fires both. An error response that names a destination with `Rouse-Place` or `Rouse-Deposit` also fires destination events.

## TypeScript

Rouse ships its own types. The JavaScript API is checked with nothing extra to install. Markup isn't: directive values are strings, so nothing checks `data-rz-text="usr.name"` against the scope. Keep logic in TypeScript, where it's checked, and keep directive values to short names.

### Typing a scope

A setup written inline in `app.scope` already has a typed context. One declared on its own takes `ScopeSetup<E>`, where `E` types `host`. Handler parameters aren't inferred either way: annotate them with `HandlerCtx<E>`, or with `RenderHandlerCtx<Item, E>` for a handler bound only inside `rz-render`.

```ts
import type { HandlerCtx, RenderHandlerCtx, ScopeSetup } from 'rousejs';

type Todo = { id: string; title: string };

const todos: ScopeSetup<HTMLUListElement> = ({ host }) => ({
  get count() { return host.children.length; },
  // el is the element the handler is bound to
  lock({ el }: HandlerCtx<HTMLButtonElement>) { el.disabled = true; },
  // Inside rz-render, render.item is the row's Todo
  remove({ render }: RenderHandlerCtx<Todo>) { console.log(render.item.id); },
});
```

### Data you describe

TypeScript can't know the shape of what a server sends or what a name looks up, so response `data` and `app.stores.get(name)` are `any` until you say otherwise. `app.store()` returns the type of the data you pass it, including its getters and methods. `app.stores.get<T>(name)` and `snapshot<T>(name)` take the type as an argument, while `app.fetch` takes none; annotate its `data`.

```ts
const cart = app.store('cart', { items: [] as string[] }); // typed from the data
const same = app.stores.get<typeof cart>('cart'); // typeof cart | undefined

const { data } = await app.fetch('/api/user'); // data is any
const user: { name: string } | null = data;
```

### Event details

`app.on` infers `detail` from the event name, with or without a target, and `dispatch(el, name, detail)` checks `detail` when `name` is a lifecycle event. `addEventListener` doesn't know the `rz:*` events; cast the event with `LifecycleEventMap`.

```ts
import type { LifecycleEventMap } from 'rousejs';

app.on('rz:fetch:error', (e) => console.warn(e.detail.status));

document.addEventListener('rz:store:patch', (e) => {
  const { detail } = e as CustomEvent<LifecycleEventMap['rz:store:patch']>;
  console.log(detail.storeName);
});
```

### Plugin types

Importing a plugin adds its methods to the types: `app.stores.push` and the other sync methods from `rousejs/sync`, and `app.sse` from `rousejs/sse`. The types cover your whole program rather than one app, so calling one on an app that didn't install the plugin compiles, then throws.

### Exported types

Import these with `import type { … } from 'rousejs'`, and the ones marked *sync* from `rousejs/sync`.

| Type | For |
| --- | --- |
| `RouseConfig` | Options for `rouse()` |
| `RouseApp` | The app that `rouse()` returns |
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
| `FetchRequest` | `app.fetch`'s options |
| `RouseResponse<T>` | What `app.fetch` resolves with; `T` types `data` |
| `RequestError` | A response's `error`: `code`, `message`, and failure details |
| `RequestInterceptor` | A `request` [interceptor](#interceptors) |
| `ResponseInterceptor` | A `response` interceptor |
| `ErrorInterceptor` | An `error` interceptor |
| `RousePlugin` | A plugin passed to `rouse({ plugins })` |
| `StoreOptions` | `app.store()` options a plugin adds; the sync plugin adds `url` and request options |
| `StoreManager` | `app.stores` |
| `SseOptions` | `app.sse()`'s options: `triggerEl`, `withCredentials`, `signal` |
| `RouseSse` | The `app.sse` function |
| `StoreStatus` *sync* | A store's sync status (`@name::status`) |
| `SyncPolicy` *sync* | A store's sync config |
| `SyncRequest` *sync* | `push()` / `pull()` options |

## Silent pitfalls

The development build catches most authoring mistakes. The ones below are easy to miss: nothing throws, and the most you get is a warning in development.

### Markup and triggers

- **Modifiers need a pipe.** `click.debounce-[400ms]` is one event named `click.debounce` and never fires. Write `click|debounce-[400ms]`.
- **The render item is always `~item`.** `~` takes no other name: `~row.title` reads `undefined` and writes nothing.
- **Key names are exact.** `key-[entr]` never fires, and `keydown|enter` (no `key-[]`) fires on every key, and only a dev warning says why. `key-[ctrl]` is wrong: the key name is `control`, the modifier is `ctrl`.
- **`rz-model` never creates a field.** Writing to a missing key warns and does nothing. Declare the field in the initial state, even as `''`.
- **URLs can read as methods.** A relative URL spelled like an HTTP method is read as one: write `./query`, not `query`.
- **Changing a directive attribute does nothing.** Rouse reads most directives once, when the element binds. Replace the element to rebind it. Only the attributes that configure a request are read fresh each time.
- **A button's click doesn't stop its form.** A `click` trigger on a submit button runs, and the form still submits natively. Put `rz-fetch` on the form with `submit`, give the button `type="button"`, or add `prevent` to the trigger.
- **Some events fire off the element.** `visibilitychange` fires on `document`, on both show and hide: use `page-visible` or `page-hidden`. `load|window` never fires if the app starts after load; use `ready`.

### Reactivity and effects

- **Scope state isn't reactive by default.** A plain field or `let` returned from setup renders once and never updates; return a `reactive` object, or a `signal` behind a getter. Don't return the bare signal: a binding calls it and overwrites its value.
- **Only plain objects and arrays are reactive.** `reactive()` returns `Map`, `Set`, `Date`, and class instances unproxied. Changes inside them never update bindings.
- **Late effects outlive the scope.** An `effect` created in a handler, in a timer, or after an `await` isn't stopped on teardown. Stop it when `term` aborts.
- **`batch()` ends at the first `await`.** Writes after an `await` inside the callback run unbatched, and only a dev warning says so. Batch the synchronous writes on each side of the `await` separately.
- **An accidental function return runs as a cleanup.** This applies to `effect(fn)` and to the `apply` of `effect(compute, apply)`: a returned function runs before every re-run and on stop. A concise arrow returns one without meaning to, as in `effect(() => state.onSave)` or `effect(compute, (v) => handlers[v])`. Use a block body. `compute` is never affected: its return is a value.
- **`compute` tracks only what it reads.** `effect(() => state.items, apply)` misses a `push`, and returning the same proxy compares equal, so mutations never reach `apply`. Return what matters: `state.items.length` or `[...state.items]`.
- **`compute` must return a value.** Without `return` it yields `undefined` every time, and `apply` runs once and never again.
- **Unbatched writes each run `apply`.** `effect(() => [state.query, state.page], apply)` runs `apply` twice when a handler writes both fields. Wrap the writes in `batch()`.
- **`apply` doesn't see its own writes.** When `apply` writes what `compute` reads, the effect doesn't re-run: `apply` never sees the written value, and the next `prev` is the value before the write. Normalize where the value is written.

### Lists

- **Duplicate keys drop items.** An item whose `rz-key` value repeats an earlier item's isn't rendered, and only a dev warning says so.
- **Moving a keyed item takes one `batch()`.** `items.push(items.shift())` is two writes, and the first removes the item, so its instance is rebuilt without its input values or nested scope state. A swap also passes through a duplicate key and warns. Write `batch(() => items.push(items.shift()))`.

### Scopes and loading

- **Scope listeners and requests are app-wide.** `app.on` in a scope listens on the whole app unless you pass `host` first, and lasts as long as the app without `signal: term`. `app.fetch` likewise keeps running after teardown without `signal: term`.
- **A removed element doesn't hear its own teardown.** Removing an element fires its remaining events (`rz:scope:disconnect`, the teardown `rz:sse:close`, an in-flight request's terminal events) from `app.root`. A listener on the element or a removed ancestor misses them. Use `app.on` and match `e.detail.host` or `e.detail.config.triggerEl`. Inside a scope, clean up with `term` instead.
- **Plugin markup needs its plugin.** Without `sync` or `sse` installed in that app, `rz-push`, `rz-pull`, `@store::status`, a store endpoint, `rz-sse`, and `sse-[name]` do nothing. The production build doesn't warn.
- **Register before scanning.** Register scopes and stores before the markup that names them is scanned. A store that a scope's `setup` creates is too late for bindings outside that scope. Registering a scope later doesn't attach it to elements already skipped, and a store registered later stays `undefined` in those bindings for good.
- **Network directives don't wait for a lazy scope.** `rz-fetch`, `rz-pull`, `rz-push`, and `rz-sse` listen from page load, even inside a scope still waiting on `rz-wake`, so a `ready` trigger doesn't wait. Use the `wake` trigger: `data-rz-sse="wake: /events"`.
- **Wake waits for every trigger.** `rz-wake` is AND: `interact timeout-[5s]` waits for both.
- **Wake and close need a host directive.** `rz-wake` does nothing without `rz-scope`, and `rz-close` nothing without `rz-sse`.

### Requests and responses

- **A removed trigger's response still lands.** Removing a trigger doesn't cancel its request. A slow response can overwrite newer content in a shared target. Give competing triggers a shared `rz-request="abort-key: …"`.
- **A `response` interceptor must return a value.** Its return replaces `data`, so returning nothing sets `data` to `undefined`.
- **Placement defaults to the host.** Without `rz-place`, an `rz-fetch` or stream element writes HTML responses and unnamed stream messages into its own `innerHTML`, so a button loses its label. A store `<script>` is the exception. Use `data-rz-place="null"` to opt out.
- **Commas separate placements.** `data-rz-place="beforeend: #log, #status"` appends to `#log` but replaces the content of `#status`, which gets the default position. Quote the list to share one position: `beforeend: '#log, #status'`.
- **CORS must allow the request.** A cross-origin server must list every header the app adds in `Access-Control-Allow-Headers`, or the request fails as `NETWORK_ERROR`. A push also needs `Content-Type` there and `PATCH` in `Access-Control-Allow-Methods`.
- **Cross-origin responses can't direct Rouse.** `Rouse-*` headers from another origin are ignored, whatever CORS exposes.
- **Scripts in placed HTML don't run.** `rz-place`, `Rouse-Place`, `rz-sse`, `rz-html`, and `app.place` insert HTML through `innerHTML`, which never runs `<script>`. Put behavior in a scope; the fragment's directives still bind.
- **Sanitize in `rz:dom:place:before`.** Set `e.detail.payload` to the cleaned HTML. A sanitizer in a `response` interceptor misses stream messages and `app.place()` content, which never reach it. `rz-html` doesn't fire the event either, so sanitize the value before you bind it.

### Stores and sync

- **Saved values beat changed defaults.** A persisted field restores its saved value on reload, so a new default, or an initial value read from a `data-*` attribute, applies only while nothing is saved. A field removed from the initial object also comes back from saved data.
- **Null in a payload deletes.** A store can hold `null`, but a pushed `null` removes the field on the server, and a `null` in a response or deposit removes the key from the store. A server serializer that omits empty values (Go `omitempty`) can never clear a field.
- **A local `delete` never reaches the server.** A push leaves the missing key out, so the server keeps it, the store reads clean, and the key comes back with the next response that includes it. Set the key to `null` instead.
- **Push isn't plain JSON.** Push bodies are sent as `application/merge-patch+json` by default. A server parsing only `application/json` (Express `express.json()`) sees an empty body. Accept that type on the server, or set `Content-Type` in the store's `rz-headers`.
- **Edit triggers watch data fields.** `edit-[@store.key]` filters on data fields. Watching an accessor's key never fires, because a setter writes its underlying field.

### Streams

- **Stream events stay local.** `sse-[name]` hears only its own element's stream and descendants. A listener beside the stream needs `sse-[name]|root`.
- **Streams send no headers.** `rz-headers`, `rz-request`, and interceptors don't apply to `rz-sse`; see [Server-sent events](#server-sent-events).
