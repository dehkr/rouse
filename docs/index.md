# Rouse

## Introduction

Rouse is a JavaScript library for reactive UI and server-driven HTML. Keep rendering markup on the server while delivering a rich user experience, without the overhead of a full SPA or meta-framework. Server updates and client reactivity share one system and one syntax, giving you a versatile tool to build anything from simple CRUD apps to live dashboards and collaborative workspaces.

> **Rouse is pre-release software.** This documentation covers Rouse version 0.20.0. The source is on [GitHub](https://github.com/dehkr/rouse), and the package is available on [npm](https://www.npmjs.com/package/rousejs).

### Features

#### Reactive state

Model UI state in local scopes and app-wide stores. Stores are reactive by default, while scopes opt in with a reactive proxy or signal primitives (built on [alien-signals](https://github.com/stackblitz/alien-signals), bundled in). Updates are fine-grained: only the bindings that read a changed value re-run.

#### Native client rendering

Render dynamic lists and conditional views from reactive state with `<template>` elements. With keyed reconciliation, reordering a list moves existing DOM nodes instead of rebuilding them. Built-in selection tracking marks selected items without polluting your underlying data, updating only the affected bindings.

#### Networking

Fetch HTML fragments or JSON on any event, directly from HTML attributes. Using response headers, the server can retarget content, update stores, or redirect—even on error responses. When a request succeeds, it can trigger client-side events as well. With the sse plugin, the server can push updates over server-sent event streams to place HTML, update stores, or fire named events.

#### State synchronization

With the sync plugin, point a store at an endpoint to keep it synchronized with your server over plain HTTP, complete with dirty tracking and conflict protection for edits made mid-request.

#### Scopes with a lifecycle

A setup function turns any element into a scope, exposing state and methods that directives inside can reference by name. Lifecycle hooks and built-in teardown give your code and third-party libraries a clean mount and unmount.

#### Isolated apps

Run multiple apps side by side on a single page. Each app keeps its own stores, scopes, interceptors, and listeners.

#### Wiring in HTML, logic in JavaScript

Directive values in `data-rz-*` attributes name paths, triggers, and targets, and are never evaluated as code—meaning Rouse works under a strict CSP with no `unsafe-eval`. Your application logic stays in JavaScript modules you can organize, type, test, and reuse. HTML attributes and the JavaScript API share the same underlying engine, letting you start in markup and drop into code whenever you need it.

## Setup

Install Rouse, create an app, and call `start()` to bind your markup.

### Install

Rouse ships as ES modules only, in two builds: a development build that logs `[Rouse]` warnings for authoring mistakes, and a minified production build. Install it via npm or import it from a CDN using `<script type="module">`.

**From npm**, `rousejs` resolves to the minified build by default. A bundler that sets the `development` condition picks the development build instead—Vite does this automatically in dev, while esbuild needs `--conditions=development`. `rousejs/sync` and `rousejs/sse` (the [plugins](#plugins)) resolve the same way.

```bash
npm install rousejs
```

```js
import { rouse } from 'rousejs';

const app = rouse();
app.start();
```

**From a CDN**, choose your build explicitly: `dist/rouse.js` (development) or `dist/rouse.min.js` (production), alongside `dist/sync[.min].js` and `dist/sse[.min].js`. Pin a single exact version across all URLs, and load core and its plugins from the same version and build. An import map keeps those URLs in one place:

```html
<script type="importmap">
  {
    "imports": {
      "rousejs": "https://cdn.jsdelivr.net/npm/rousejs@0.20.0/dist/rouse.min.js"
    }
  }
</script>
<script type="module">
  import { rouse } from 'rousejs';
  const app = rouse();
  app.start();
</script>
```

For subresource integrity, use the import map's `integrity` field. A `<script integrity>` attribute covers only the file in its `src`, not the modules that file imports.

### Create and start an app

An app owns one region of your page (the entire document by default). To set one up, create an instance with `rouse()`, register what your markup and requests need (such as [scopes](#scopes) and [stores](#stores)), then start it. `start()` scans the app root, initializes scopes, and binds every directive it finds synchronously before returning.

```js
import { rouse } from 'rousejs';

// Create the app
const app = rouse();

// Register your scopes, stores, interceptors, and listeners
app.scope('counter', () => { /* ... */ });
app.store('prefs', { theme: 'dark' });
app.interceptor('request', addAuth);
app.on('rz:fetch:error', showToast);

// Scan the root, set up scopes, and bind directives
app.start();
```

Order matters because registration isn't retroactive. A scope or store registered after `start()` applies only to DOM scanned afterward, and a late interceptor or listener misses requests and events that already fired (such as a request from a `ready` trigger). Conversely, a store declared in markup with `<script data-rz-store>` doesn't exist until `start()`, so code running before `start()` cannot read it.

To shut an app down, call `destroy()`. It stops watching the page, tears down scopes and bindings, removes `app.on` listeners, and aborts in-flight requests. A destroyed app cannot be restarted.

### What Rouse watches

After the initial scan, Rouse observes the DOM for added and removed nodes—HTML inserted later is bound automatically. Moving an existing node within the app does not tear it down: scopes keep their state, `ready` requests aren't sent again, and bindings follow the scope the node lands in.

Rouse does ***not*** observe attribute mutations. A directive attribute declares what an element is wired to, and Rouse reads it when it binds the element. To change what the element does at runtime, change the state it reads rather than the attribute. Request settings aren't wiring, so Rouse reads them each time a request is sent (see [changing requests](#changing-requests)).

Plain DOM attributes—such as a `data-id` that a handler reads from `el.dataset` (see [handler context](#handler-context))—are read directly from the element when accessed, so handlers always see the current value.

### Config options

Options passed to `rouse()` are optional and become read-only once the app is created.

```js
const app = rouse({
  baseUrl: '/api',
  headers: { 'X-Tenant': '42' },
  timeout: 10000, // Aborts a request after 10 seconds
});
```

| Config key | Default | Meaning |
| --- | --- | --- |
| `root` | `document.documentElement` | Element or CSS selector the app owns. It can't be inside another app's root or contain one (see [multiple apps](#multiple-apps)) |
| `baseUrl` | `''` | Base path or URL for relative URLs in `rz-fetch`, `app.fetch`, and plugin sync/stream endpoints |
| `headers` | `{}` | Sent with every fetch, push, and pull (pushes ignore an app-wide `Content-Type`; set a header to `null` to remove it) |
| `credentials` | browser default (`same-origin`) | `fetch` `credentials` mode for every fetch, push, and pull |
| `timeout` | `0` (none) | Aborts a fetch, push, or pull after this many milliseconds; overridden by a per-request `timeout` |
| `plugins` | `[]` | Plugins to install (see [plugins](#plugins)) |

`baseUrl` resolves like a directory rather than a string prefix. With `baseUrl: '/api'`, `users` resolves to `/api/users`, whereas a leading slash replaces the base path (`/users` resolves to `/users`). Full `http(s)` URLs ignore `baseUrl`.

Streams are configured separately: `headers`, `credentials`, and `timeout` do not apply to `rz-sse` or `app.sse()` (see [server-sent events](#server-sent-events)).

## Plugins

Core Rouse covers scopes, stores, rendering, and fetch requests. Store sync and server-sent events are optional plugins you can drop in when your app needs them.

### The sync plugin

`sync` keeps a store synchronized with a server endpoint by pushing local changes and pulling fresh data. It adds:

- The `rz-push` and `rz-pull` [directives](#directives), along with matching `app.stores` methods, to send and refresh a store (see [syncing with a server](#syncing-with-a-server))
- Per-store sync status tracking (see [store status](#store-status))
- Dirty tracking for unsaved edits, allowing you to check for or revert local changes (see [unsaved edits](#unsaved-edits))
- Per-store endpoint configuration with custom headers and request options (see [configuring requests](#configuring-requests))

### The sse plugin

`sse` lets the server push updates over server-sent event streams to place HTML, update stores, or fire named events. It adds:

- The `rz-sse` and `rz-close` [directives](#directives), along with the `app.sse()` method, to open and close streams (see [server-sent events](#server-sent-events))
- The `sse-[name]` [trigger](#trigger-grammar) to respond to named stream events (see [messages](#messages))

### Installing plugins

Pass each plugin to `rouse()` when you create the app:

```js
import { rouse } from 'rousejs';
import { sync } from 'rousejs/sync';
import { sse } from 'rousejs/sse';

const app = rouse({ plugins: [sync, sse] });
```

Plugins are scoped to the specific app instance they are passed to—if multiple apps on a page use a plugin, each must list it in `plugins`. Every plugin must also match the exact version of core `rousejs`, or `rouse()` throws.

Directives, triggers, and `::status` reads that need a missing plugin do nothing, and only the development build warns. Calling `app.sse()` or a sync method on `app.stores` without the corresponding plugin installed throws an error.

From a CDN, map each plugin alongside `rousejs` in your import map using the same version and build as core:

```html
<script type="importmap">
  {
    "imports": {
      "rousejs": "https://cdn.jsdelivr.net/npm/rousejs@0.20.0/dist/rouse.min.js",
      "rousejs/sync": "https://cdn.jsdelivr.net/npm/rousejs@0.20.0/dist/sync.min.js",
      "rousejs/sse": "https://cdn.jsdelivr.net/npm/rousejs@0.20.0/dist/sse.min.js"
    }
  }
</script>

<!-- The JavaScript imports stay the same -->
```

## Syntax

Rouse markup is plain HTML, and directives are ordinary `data-*` attributes—any server template that can output an attribute can write Rouse. A directive value *names* something (a piece of state, a method, or a trigger) rather than computing it. Logic stays in JavaScript, where it can be tested, typed, and reused.

> **Rouse attributes start with `data-rz-`.** These docs refer to directives without the `data-` attribute prefix (as in `rz-on`), but in markup you must write `data-rz-on`—the short spelling is ignored.

```html
<!--
Bare paths resolve against the nearest scope, while the `@` and `~` sigils
let you address stores or render items, respectively.
-->
<div data-rz-scope="profile">
  <h2 data-rz-text="user.name"></h2>
  <span
    data-rz-text="@cart.count"
    data-rz-class="busy: @cart::status.syncing"
  ></span>
  <a data-rz-attr="href: profileUrl, aria-current: isCurrent">Profile</a>
  <ul>
    <template data-rz-render="@cart.items">
      <li data-rz-text="~item.title"></li>
    </template>
  </ul>
</div>
```

### Addressing

A bare path reads from the nearest [scope](#scopes). Prefix a store name with `@` to address an app-wide [store](#stores) (`@cart`), or use `~item` to reference the item `rz-render` is [rendering](#render). Paths use dot notation for both objects and arrays (`user.name`, `@names.list.0`). Bracket syntax is not supported—write `list.0` instead of `list[0]`.

| Form | Resolves to | Example |
| --- | --- | --- |
| Bare path | A key on the nearest enclosing `data-rz-scope` | `count`, `user.name` |
| `@name` | A store | `@cart` |
| `@name.path` | A field in a store | `@cart.items` |
| `@name::status` | A store's read-only sync status (requires the sync plugin) | `@cart::status.syncing` |
| `~item` | The current `rz-render` item | `~item` |
| `~item.path` | A field on the current item | `~item.title` |
| `~item::index`,<br>`~item::position` | The item's position, counting from zero (`index`) or one (`position`) | `~item::position` |

In the table above, `name` and `path` represent your store name and key path, while `item`, `status`, `index`, and `position` are fixed keywords.

### Writing directive values

Directive values don't evaluate code, so expressions, string interpolation, and function call arguments are not supported. Writing `archive(7)` looks for a key literally named `archive(7)` and matches nothing. Instead, define a method named `archive` in JavaScript and pass parameters through ordinary `data-*` attributes:

```html
<section data-rz-scope="articles">
  <button data-rz-on="click: archive" data-id="7">Archive</button>
</section>
```

The handler receives the element carrying the directive as `el` (see [handler context](#handler-context)). Note that values in `dataset` are always strings:

```js
app.scope('articles', () => ({
  archive({ el }) {
    const id = Number(el.dataset.id); // 7
    // ...
  },
}));
```

A scope setup function reads `host.dataset` the same way from the `data-rz-scope` element (see [setup context](#setup-context)).

### Separating values

Many directives accept a list of `key: value` pairs with strict separator rules:

- A **colon followed by whitespace** (`: `) separates a key from its value.
- A **comma followed by whitespace** (`, `) separates pairs.

If a key or value contains either separator, wrap it in quotes. CSS declarations in `rz-style` often contain both:

```html
<!-- Quotes prevent the colons and commas inside each declaration from splitting -->
<p data-rz-style="'font-family: Georgia, serif': useSerif, 'color: red': hasError"></p>
```

Quoting works on values as well as keys—for example, a header value containing a comma:

```html
<button
  data-rz-fetch="click: /api/items"
  data-rz-place="innerHTML: #items"
  data-rz-headers="Accept: 'text/html, application/json', X-Tenant: 42"
>Load</button>
```

Separators nested inside parentheses, brackets, or braces are already safe, as in the inline JSON below. Wrap the `rz-send` attribute value in single quotes so the JSON's double quotes stay intact:

```html
<button
  data-rz-fetch="click: POST /search"
  data-rz-send='query, {"page": 2, "sort": "date"}'
  data-rz-place="innerHTML: #results"
>Search</button>
```

`rz-disable` and `rz-indicator` are the two exceptions: each treats its entire value as a single CSS selector list, so `data-rz-disable="#e1, #e2"` works as written.

## Directives

Directives are how server-rendered HTML declares its behavior. Each directive performs a single job—bind state to the DOM, handle an event, send a request, or route a response—and an element can combine as many as it needs.

A todo form shows how they fit together. It submits without a full page load, with each behavior declared in its own attribute:

```html
<!--
The todos scope exposes draft and isEmpty. On submit, POST the form's
fields to its action (/todos) and append the returned HTML to #todo-list.
The fieldset is disabled while the request runs.
-->
<section data-rz-scope="todos">
  <form
    action="/todos"
    method="post"
    data-rz-fetch="submit"
    data-rz-place="beforeend: #todo-list"
    data-rz-disable="#todo-fields"
  >
    <fieldset id="todo-fields">
      <input name="title" data-rz-model="draft">
      <!-- Disabled by default; nothing submits until the scope binds isEmpty -->
      <button disabled data-rz-attr="disabled: isEmpty">Add</button>
    </fieldset>
  </form>
  <ul id="todo-list"></ul>
</section>
```

### All directives

Every directive, its job, and typical usage.

| Directive | What it does |
| --- | --- |
| `rz-scope` | Binds a registered scope to the element and its descendants. Bare paths resolve against the nearest scope and never reach an outer one. An empty value starts an anonymous scope with no state. An unregistered name warns, and bindings inside stay unbound (see [scopes](#scopes)).<br>**Example:**<br>`data-rz-scope="search"` |
| `rz-text` | Writes a value as the element's `textContent`, replacing any existing children. `null` and `undefined` clear the text.<br>**Examples:**<br>`data-rz-text="@user.name"`<br>`data-rz-text="formattedPrice"` |
| `rz-html` | Writes a string as the element's `innerHTML`. Directives inside that HTML bind too, so never pass user input or unsanitized markup.<br>**Example:**<br>`data-rz-html="previewHtml"` |
| `rz-attr` | Sets attributes from `name: path` pairs. `false`, `null`, or `undefined` removes one, `true` sets it empty, and `aria-*` booleans write `"true"` or `"false"`. Use `rz-class` and `rz-style` for `class` and `style`.<br>**Example:**<br>`data-rz-attr="href: profileUrl, aria-expanded: open"` |
| `rz-prop` | Sets DOM properties from `name: path` pairs without string coercion. Use it for state not reflected by attributes (such as a checkbox's `indeterminate`) or to pass arrays and objects to custom elements. Property names are case-sensitive.<br>**Example:**<br>`data-rz-prop="checked: done, items: @cart.items"` |
| `rz-class` | Toggles the space-separated classes on the left based on the truthiness of the path on the right. A standalone path accepts a class string, an array of class names (falsy entries are skipped), or a `{ class: bool }` object. Existing classes in your markup are preserved.<br>**Examples:**<br>`data-rz-class="active selected: isChosen"`<br>`data-rz-class="themeClass"` |
| `rz-style` | Toggles a quoted CSS declaration, or sets a single property by its CSS name (such as `background-color`). A standalone path accepts a declaration string or an object whose camelCase keys map to CSS properties. Setting a property to `false` or `null` removes it. Other inline styles are preserved.<br>**Examples:**<br>`data-rz-style="'color: red': hasError"`<br>`data-rz-style="background-color: @theme.color"`<br>`data-rz-style="themeStyles"` |
| `rz-model` | Two-way binds a form control or `contenteditable` element (see [two-way binding](#two-way-binding-with-rz-model)).<br>**Examples:**<br>`data-rz-model="query"`<br>`data-rz-model="value-changed: @names.list.0"` |
| `rz-on` | Calls a method on the scope, a store, or `~item` when a trigger fires. The method receives `{ el, e, render }` and no other arguments, so pass values via `data-*` attributes. The path must resolve to a function at bind time.<br>**Examples:**<br>`data-rz-on="submit\|prevent: @cart.checkout"`<br>`data-rz-on="keydown\|key-[enter]: save, keydown\|key-[escape]: cancel"` |
| `rz-render` | On a `<template>` (or a `<defs>` inside `<svg>`): renders an array (once per item), number (`n` copies), object (once), or boolean (conditionally), exposing the current value as `~item`. Rendered instances are inserted after the `<template>`, and each can contain multiple top-level elements (see [render](#render)).<br>**Examples:**<br>`<template data-rz-render="@todos.items">`<br>`<defs data-rz-render="routes">` |
| `rz-key` | Names the field that identifies each item, written as a dot path without `~item`. Without a key, instances are matched by index, so focus and input state won't follow reordered items. Duplicate keys are not rendered. Add it whenever a list reorders or refetches (see [keys](#keys)).<br>**Example:**<br>`data-rz-key="id"` |
| `rz-fetch` | Sends an HTTP request on a trigger. The value takes `[METHOD] [URL]`, and a link or form can supply the URL itself (see [URL and method](#url-and-method)). Returned HTML goes to `rz-place`, and returned JSON goes to `rz-deposit`.<br>**Example:**<br>`data-rz-fetch="click: POST /todos"` |
| `rz-send` | Appends data to a fetch payload alongside the element's own form values. A path is sent under its final segment, while `@store` or `~item` sends all of its data fields. Also accepts inline JSON and `selector: <css>`. Later sources override earlier ones on shared keys (see [payload](#payload)).<br>**Example:**<br>`data-rz-send='query, @filters, {"page": 2}'` |
| `rz-headers` | Sets request headers as `key: value` pairs or inline JSON, overriding app-level headers per key (`null` removes a header). For `push` and `pull` sync requests, place this on the store's `<script>` tag.<br>**Example:**<br>`data-rz-headers="X-Tenant: 42"` |
| `rz-request` | Sets request options: `timeout`, `abort-key`, `credentials`, `keepalive`, `redirect`, and `cache`. For `push` and `pull` sync requests, place this on the store's `<script>` tag (see [request options](#request-options)).<br>**Example:**<br>`data-rz-request="timeout: 5s, keepalive"` |
| `rz-indicator` | Names the elements that get the `rouse-request` class while a request is in flight (for styling spinners). Accepts a CSS selector, or `null` for none. Defaults to the triggering element.<br>**Example:**<br>`data-rz-indicator="#spinner"` |
| `rz-disable` | Disables elements while a request is in flight and re-enables them afterward. An empty value targets the triggering element itself. Works on buttons, fields, and fieldsets (not forms or links). Elements that were already disabled stay disabled.<br>**Example:**<br>`data-rz-disable` |
| `rz-place` | Places an HTML response into the DOM. Write `position: selector`, or a position alone to target the triggering element itself. Without `rz-place`, returned HTML is ignored unless the server sends a `Rouse-Place` header (see [placing HTML](#placing-html)).<br>**Example:**<br>`data-rz-place="beforeend: #log"` |
| `rz-deposit` | Merges a JSON object into a store using JSON Merge Patch semantics (so `null` deletes a key), overwriting any unsaved edits on the keys it updates. Without it, JSON goes nowhere unless the server sends `Rouse-Deposit` (see [updating from the server](#updating-from-the-server)).<br>**Example:**<br>`data-rz-deposit="@results"` |
| `rz-store` | Declares a store on a `<script type="application/json">` element, using its body as initial state. Add an endpoint (`name: /url`) to enable syncing via the sync plugin. Swapping in a new `<script>` re-seeds the store (see [declarative stores](#declarative-stores)).<br>**Example:**<br>`data-rz-store="cart: /api/cart"` |
| `rz-push` | Sends the entire store as a `PATCH` request. With an `edit` trigger, it autosaves and sends only when something changed. A push triggered while the store is syncing waits (see [syncing with a server](#syncing-with-a-server)). Requires the sync plugin.<br>**Example:**<br>`data-rz-push="click: @cart"` |
| `rz-pull` | Fetches the store via `GET` and merges the response, preserving any unsaved local edits. Dropped if a sync request is already in flight (see [syncing with a server](#syncing-with-a-server)). Requires the sync plugin.<br>**Example:**<br>`data-rz-pull="ready interval-[30s]: @cart"` |
| `rz-sse` | Opens an `EventSource` connection (one per element). Unnamed messages route to `rz-place` or `rz-deposit`, while named ones fire `sse-[name]` triggers (see [server-sent events](#server-sent-events)). Requires the sse plugin.<br>**Example:**<br>`data-rz-sse="ready: /events"` |
| `rz-close` | Closes that element's SSE stream when *any* listed trigger fires. The next open trigger reopens the stream (see [server-sent events](#server-sent-events)). Requires the sse plugin.<br>**Example:**<br>`data-rz-close="sse-[done]"` |

### Two-way binding with `rz-model`

Use `rz-model` when a form control and a piece of state should stay in sync. The control displays the state, and user input writes back to it. State takes precedence on initialization—when the directive binds, the state's value replaces whatever the server rendered into the control.

What lands in state depends on the element, and so does the event that writes it:

| Element | Value | Default trigger |
| --- | --- | --- |
| Text inputs, textareas, `contenteditable` | String | `input` |
| `number` and `range` inputs | Number, or `undefined` when empty | `input` |
| Checkbox | Boolean | `change` |
| Radio buttons | The selected button's `value` | `change` |
| `<select>` | String, or an array when `multiple` is set | `change` |
| Custom elements | The `.value` property | None (name one explicitly: `value-changed: @names.list.0`) |

The path must name something `rz-model` can write to: a value, or a getter with a matching setter, but not a method (for a signal, see [exposing signals in a scope](#exposing-signals-in-a-scope)). The key must also exist already, since `rz-model` never creates missing properties. On a store initialized as `{}`, `data-rz-model="@user.name"` logs a warning and writes nothing, so declare every bound field in your initial state, even as `''` or `null`.

#### Combining `rz-model` with triggers and modifiers

To run logic after the user updates a control, pair `rz-model` with `rz-on` on the same element:

```html
<select data-rz-model="state.sort" data-rz-on="change: reload">
  <option value="new">Newest</option>
  <option value="top">Top</option>
</select>
```

Because `rz-model` writes before `rz-on` handlers run, `reload` sees the newly selected value.

You can also specify an explicit trigger on `rz-model` to override its default. For example, `change: state.query` writes a text field's value only on blur or Enter, while `debounce` delays the write and `throttle` limits how often it happens:

```html
<!-- The paragraph catches up 400 ms after typing stops -->
<input data-rz-model="input|debounce-[400ms]: state.query">
<p data-rz-text="state.query"></p>
```

Note that delaying an `rz-model` write changes execution order: an un-delayed `rz-on` handler on the same element runs first and reads the previous value.

### Handler context

A method called from a directive receives one argument: `{ el, e, render }` (`HandlerCtx`).

| Member | What it is |
| --- | --- |
| `el` | The element the directive is bound to |
| `e` | The triggering event, or a synthetic `CustomEvent` when a display binding (`rz-text`, `rz-attr`, and so on) calls the method |
| `render` | `{ item, index }` of the enclosing `rz-render` instance (both are `null` outside an `rz-render`) |

#### Using `this` in a method

Methods often operate on sibling data—for instance, a cart's `clear` method might set `this.items = []`. Rouse invokes methods just like standard JavaScript property calls, binding `this` to whatever precedes the method name in the path:

- `save` —> the scope itself
- `actions.save` —> `actions`
- `@cart.clear` —> the `cart` store
- `~item.toggle` —> the current render item

`rz-on` resolves its path dynamically each time a trigger fires, so a keyed `rz-render` instance always invokes the method on its current item. However, the path must resolve to a function when `rz-on` first binds—if it doesn't, `rz-on` logs a warning and attaches no listeners, and assigning a function later has no effect.

#### Functions in bindings

Display bindings such as `rz-text` and `rz-attr` also accept methods and write their return values. Binding methods must be synchronous. Rouse writes the return value without awaiting it. Use a method when the output depends on the specific element asking, such as a currency code placed in a `data-*` attribute by the server:

```js
// Markup: <strong data-currency="EUR" data-rz-text="total"></strong>
app.scope('order', () => {
  const state = reactive({ price: 4, quantity: 3 });

  return {
    state,
    // Writes €12.00 in an English locale
    total({ el }) {
      const format = new Intl.NumberFormat(undefined, {
        style: 'currency',
        currency: el.dataset.currency,
      });
      return format.format(state.price * state.quantity);
    },
  };
});
```

For a value that depends only on state, define a getter on your `reactive()` object. Rouse treats it as a `computed()`, so the result is cached and shared by every binding that reads it (see [computeds](#computeds)).

#### When a method throws

If a method throws or returns a rejected promise, Rouse logs the error (in production as well as development) without rethrowing it. To react to the failure, catch it inside the method. Otherwise:

- A trigger keeps working, and calls the method again the next time it fires.
- A binding whose method throws writes `undefined`.

A getter that throws inside a binding behaves the same way, except that an `rz-model` input preserves its current DOM value until the getter recovers.

## Trigger grammar

Rouse doesn't guess when something should happen. Every event-driven directive spells out its triggers using one grammar that covers DOM events, timers, viewport and media changes, store edits, and server events. Regardless of the source, the syntax always reads `when: what`.

`rz-on`, `rz-fetch`, `rz-push`, `rz-pull`, `rz-sse`, `rz-close`, and `rz-model` all share this grammar (`rz-model` can also infer its trigger automatically from the element type).

```html
<!-- Call save on click -->
<button data-rz-on="click: save">Save</button>

<!-- Call search 400 ms after typing stops; | introduces modifiers -->
<input data-rz-on="input|debounce-[400ms]: search">

<!-- Two pairs: typing validates; Escape clears -->
<input data-rz-on="input: validate, keydown|key-[escape]: clear">

<!-- Two triggers sharing one subject: either fires it -->
<a href="/panel" data-rz-on="pointerover focusin: preload">Panel</a>
```

### Writing triggers

Each of these directives takes a comma-separated list of `triggers: subject` pairs. The triggers define *when* the action fires, and the subject defines *what* happens based on the directive:

- `rz-on` names a method.
- `rz-fetch` names a request.
- `rz-sse` names a stream URL.
- `rz-push` and `rz-pull` name a store.
- `rz-model` names a state path.

`rz-model` can omit the trigger, and `rz-fetch` on a link or form can omit the subject (see [two-way binding](#two-way-binding-with-rz-model) and [URL and method](#url-and-method)). `rz-close` accepts only triggers, separated by spaces.

A comma followed by a space (`, `) separates one pair from the next. Within a pair, space-separated triggers share the same subject—for example, `data-rz-on="pointerover focusin: preload"` fires on either event.

A trigger starts with a name: either a built-in [source](#trigger-sources) (such as `ready` or `edit-[@cart]`) or any DOM or custom event. Events include Rouse's [lifecycle events](#lifecycle-events) and those a server sends with the `Rouse-Trigger` [response header](#response-headers). Colons inside event names are safe because only a colon followed by whitespace (`: `) ends the trigger list. Any trigger works on any directive that supports the grammar:

```html
<!--
Debounced edits to the `filters` store send its data to `/search`,
and the list shows the results.
-->
<ul
  data-rz-fetch="edit-[@filters]|debounce-[400ms]: /search"
  data-rz-send="@filters"
  data-rz-place="innerHTML"
></ul>
```

### Modifiers

Modifiers refine a trigger without adding boilerplate to your JavaScript methods. They filter which events match, control timing and frequency, change the listener target, or call event methods automatically. Add them after the trigger name, following a single pipe (`|`) and separated from each other by dots (`.`):

```html
<!-- One | after the name, then dots between modifiers -->
<textarea data-rz-on="keydown|ctrl.key-[enter].prevent: send"></textarea>

<!-- Brackets hold one argument, so spaces and commas inside are literal -->
<section data-rz-on="media-[(min-width: 640px)]|once: expand"></section>
```

| Modifier | What it does |
| --- | --- |
| `self` | Fires only when the element itself is `event.target`, ignoring events bubbled from descendants. Useful for closing a modal backdrop without reacting to clicks inside the dialog.<br>**Example:**<br>`data-rz-on="click\|self: close"` |
| `outside` | Fires only for events originating outside the element (such as clicking outside a dropdown menu to close it). Listens on `document`.<br>**Example:**<br>`data-rz-on="click\|outside: close"` |
| `key-[key]` | Fires only for that key, matched case-insensitively against `KeyboardEvent.key`. Use `key-[space]` for the spacebar, and chain multiple to match any of several keys. `[`, `(`, `{`, `"`, and `'` can't be written, and an unclosed bracket swallows the rest of the value.<br>**Examples:**<br>`data-rz-on="keydown\|key-[escape]: close"`<br>`data-rz-on="keydown\|key-[enter].key-[space]: toggle"` |
| `ctrl`, `alt`, `shift`, `meta` | Requires the named modifier key to be held (`meta` is Cmd on macOS and the Windows key elsewhere). On keyboard events, pair these with `key-[key]`, as a modifier alone matches nothing; on mouse events, they filter on their own.<br>**Examples:**<br>`data-rz-on="keydown\|ctrl.key-[s].prevent: save"`<br>`data-rz-on="click\|shift: selectRange"` |
| `loose` | Allows the trigger to match even when extra modifier keys not named in the trigger are held.<br>**Example:**<br>`data-rz-on="keydown\|key-[enter].loose: send"` |
| `once` | Fires a single time, then removes the trigger (events rejected by filters don't count). All modifiers on that trigger are removed with it—so a second submit on `submit\|prevent.once` proceeds to standard browser submission.<br>**Example:**<br>`data-rz-on="pointerenter\|once: preload"` |
| `debounce`,<br>`debounce-[wait]` | Waits until the specified time `wait` (default `300ms`) has passed without another event, so a burst of keystrokes or resize events fires once, after it pauses.<br>**Example:**<br>`data-rz-on="input\|debounce-[400ms]: search"` |
| `throttle`,<br>`throttle-[wait]` | Fires at most once per `wait` interval (default `150ms`) during continuous events, firing on both the leading and trailing edges by default. Ideal for scrolling and pointer movement.<br>**Example:**<br>`data-rz-on="scroll\|window.throttle-[100ms]: track"` |
| `leading`, `trailing` | Control when a `debounce` or `throttle` fires: at the start of a burst (`leading`), the end (`trailing`), or both. Specifying either overrides the default (`trailing` for `debounce`, both for `throttle`), so include both to get both.<br>**Example:**<br>`data-rz-on="click\|debounce.leading: checkout"` |
| `window` | Attaches the listener to `window` for global events such as `resize` or app-wide shortcuts. Filters still apply, and the listener is cleaned up when the element is removed.<br>**Example:**<br>`data-rz-on="keydown\|window.key-[escape]: close"` |
| `document` | Attaches the listener to `document` for document-level events such as `selectionchange`.<br>**Example:**<br>`data-rz-on="selectionchange\|document: update"` |
| `root` | Attaches the listener to `app.root` to hear events that bubble up from anywhere in the app.<br>**Example:**<br>`data-rz-on="rz:fetch:success\|root: refresh"` |
| `prevent` | Calls `event.preventDefault()` on every event that passes the trigger's filters, even if execution is debounced or throttled. Use it to stop a form from submitting, for example (see [links and forms](#links-and-forms)).<br>**Example:**<br>`data-rz-on="submit\|prevent: save"` |
| `stop` | Calls `event.stopPropagation()`, preventing ancestor listeners from receiving the event.<br>**Example:**<br>`data-rz-on="click\|stop: select"` |
| `stop-immediate` | Calls `event.stopImmediatePropagation()`, also blocking any subsequent listeners attached to the same element.<br>**Example:**<br>`data-rz-on="click\|stop-immediate: select"` |
| `capture` | Listens during the capture phase so the element handles the event before its descendants. Required on an ancestor to observe non-bubbling events such as `focus`.<br>**Example:**<br>`data-rz-on="focus\|capture: highlight"` |
| `passive` | Hints to the browser that the handler will not call `preventDefault()`, preventing scroll blocking. Do not combine with `prevent`.<br>**Example:**<br>`data-rz-on="touchstart\|passive: startSwipe"` |

#### Durations and syntax errors

A `wait` duration (like a source's `delay`) accepts plain milliseconds (`400`) or a number with a unit: `ms`, `s`, or `m`. If a `debounce` or `throttle` duration can't be parsed (such as `debounce-[4oo]`), Rouse logs a warning and falls back to the default.

Malformed triggers are never guessed at:

- A second pipe (`click|a|b`), an empty segment (`click||once`), or a leading pipe logs a warning and skips the trigger.
- An unknown modifier, or an argument on a modifier that takes none (such as `once-[5]`), is dropped with a dev warning while the rest of the trigger still runs—for example, `keydown|enter` warns and fires on every key.
- An argument on an event that takes none is ignored.

#### Exact key matching

Once a trigger specifies a key or modifier key, matching is exact: `keydown|key-[enter]` ignores Shift+Enter, so write `keydown|shift.key-[enter]` if you want that combination (whereas a bare `keydown` fires on every key). To react while a modifier key is held down, pair `keydown|key-[alt]` with `keyup|key-[alt]`, since modifier keys don't auto-repeat on macOS.

### Links and forms

Links, forms, and submit buttons have built-in browser navigation behavior. When you attach a trigger to a link's `click`, a form's `submit`, or a submit button's `click`, the directive determines whether default navigation still occurs. Remember that a `<button>` inside a `<form>` defaults to `type="submit"` unless specified otherwise.

Network directives (`rz-fetch`, `rz-push`, `rz-pull`, and `rz-sse`) automatically cancel default navigation because they handle the server interaction themselves. Everything else—including `rz-on` and `app.on`—allows normal browser navigation unless you add `prevent`:

```html
<!-- The request replaces the form submission -->
<form action="/comments" method="post" data-rz-fetch="submit">…</form>

<!-- Without prevent, the browser would also follow the link -->
<a href="/help" data-rz-on="click|prevent: openHelp">Help</a>
```

#### Sending a form's fields

Place `rz-fetch` on the `<form>` element rather than on its submit button. A `click` on the button cancels the submission, so the request includes none of the form's fields and the browser never validates them:

```html
<!-- Sends no title, and skips validation -->
<form>
  <input name="title" required>
  <button data-rz-fetch="click: POST /drafts">Save</button>
</form>

<!-- Validates, then sends the title -->
<form data-rz-fetch="submit: POST /drafts">
  <input name="title" required>
  <button>Save</button>
</form>
```

#### Clicks that still navigate

Even on network directives, two cases are left to default browser behavior:

- **Listeners elsewhere:** A trigger using `outside`, `window`, `document`, or `root` never cancels default behavior unless you explicitly add `prevent`, because it observes events outside the bound element.
- **Modified clicks on links:** A trigger that would normally cancel link navigation ignores clicks made while Ctrl, Cmd, Shift, or Alt is held, preserving standard browser behavior for opening links in new tabs or windows. To intercept modified clicks yourself, include the modifier explicitly (such as `click|ctrl`).

### Trigger sources

Trigger sources cover moments that standard DOM events don't represent: app startup, timers, viewport or media changes, store edits, and server-sent messages. Use a source anywhere an event name is expected. In markup, removing the element automatically tears down the source (though any in-flight request it already started still completes). With `app.on`, removing an element does not clean up the listener—pass an `AbortSignal` or call the returned teardown function.

```html
<!-- Brackets hold the source's argument, and once still applies -->
<div data-rz-fetch="intersect-[0.5]|once: /more" data-rz-place="innerHTML"></div>

<!-- Two sources for a request: at startup, and whenever the tab becomes visible -->
<div data-rz-fetch="ready page-visible: /feed" data-rz-place="innerHTML"></div>
```

| Source | What it does |
| --- | --- |
| `ready` | Fires once the app has started. Elements added or bound later fire `ready` immediately, so it also works as an "on mount" trigger. On an element within a [scope](#scopes), it fires after setup and the `connect()` [hook](#lifecycle-hooks) has run, so handlers and requests can rely on initialized scope state.<br>**Example:**<br>`data-rz-fetch="ready: /stats"` |
| `timeout-[delay]` | Fires once after `delay`. A delay of `0` schedules on the next task, matching `setTimeout`.<br>**Example:**<br>`data-rz-on="timeout-[5s]: dismiss"` |
| `interval-[delay]` | Fires every `delay`, starting after the first interval elapses (pair with `ready` to fire immediately as well). A delay of `0` or less logs a warning and never fires.<br>**Example:**<br>`data-rz-fetch="ready interval-[30s]: /stats"` |
| `idle` | Fires once when the browser becomes idle via `requestIdleCallback` (falling back to running almost immediately in browsers without it).<br>**Example:**<br>`data-rz-fetch="idle: /recommendations"` |
| `media-[query]` | Fires whenever the CSS media query matches—including at the start if it already does, and again each time it transitions back to matching (it does not fire when it stops matching). Inside a scope, an initial match waits for setup and `connect()`, just like `ready`.<br>**Example:**<br>`data-rz-on="media-[(min-width: 640px)]: expand"` |
| `intersect`,<br>`intersect-[ratio]` | Fires each time the element enters the viewport with at least `ratio` visible (`0` to `1`, defaulting to `0`), including on initial bind. A high ratio never fires on an element too large to show that much of itself.<br>**Example:**<br>`data-rz-fetch="intersect\|once: /comments"` |
| `page-visible`,<br>`page-hidden` | Fires whenever the document becomes visible or hidden (such as switching tabs or minimizing). Neither fires on initial load, so pair `page-visible` with `ready`. Requests sent on `page-hidden` should enable `keepalive` (see [request options](#request-options)).<br>**Examples:**<br>`data-rz-fetch="ready page-visible: /feed"`<br>`data-rz-on="page-hidden: pause, page-visible: resume"` |
| `edit-[@store]`,<br>`edit-[@store.key]` | Fires when your code (handlers, effects, timers) or `rz-model` edits the store or that top-level key—once for all the writes in a tick. Deeper paths such as `@store.a.b` watch top-level key `a`. The key must name a data field, since a getter or setter's key never fires. Sync responses, deposits, `update()`, and `revert()` do not trigger `edit`—use an [effect](#effects) to react to all state changes.<br>**Examples:**<br>`data-rz-fetch="edit-[@filters.query]\|debounce-[400ms]: /search"`<br>`data-rz-push="edit-[@cart]\|debounce-[800ms]: @cart"` |
| `sse-[name]` | Fires on a server-sent event named `name` from a stream on this element or its descendants. Add `root` to hear every stream in the app, and use `sse-[message]` for unnamed messages (see [server-sent events](#server-sent-events)). Requires the sse plugin.<br>**Examples:**<br>`data-rz-fetch="sse-[cart-updated]: /cart"`<br>`data-rz-on="sse-[tick]\|root: count"` |

#### Modifiers on sources

Because trigger sources aren't DOM events, only `once` and timing modifiers (`debounce`, `throttle`, `leading`, `trailing`) apply to them—plus `window`, `document`, or `root` on `sse-[name]`. Any other modifier is ignored without a warning.

## Reactivity

Rouse updates the DOM by tracking exactly what each binding reads, not by re-rendering. Every binding is backed by a fine-grained effect that re-runs only when one of its dependencies changes. While stores are reactive out of the box, state inside a scope is only reactive when you build it using Rouse's reactivity primitives exported from `rousejs`:

| Function | Returns | Use for |
| --- | --- | --- |
| `reactive(obj, options?)` | A deep proxy | Objects and arrays you change in place |
| `signal(val)` | A function: `s()` reads, `s(v)` writes | A single value you replace as a whole |
| `computed(fn)` | A function: `c()` reads | A cached value derived from other reactive state |
| `effect(fn)`,<br>`effect(compute, apply, options?)` | A `stop()` function | Side effects that re-run when reactive state changes |
| `batch(fn)` | The return value of `fn` | Grouping writes so effects run once |

Writes are synchronous. The DOM updates as soon as you change state, which lets a handler write and then query an element that `rz-render` just inserted. Writing the value that's already there triggers nothing.

`rousejs` also exports `selection()` for tracking selected items in an `rz-render` list (see [selected items](#selected-items)).

### Reactive proxies

`reactive()` is the main way to write state in Rouse. It wraps a plain object or array in a deep proxy. You read and write it like the original, and changes are tracked however deeply they're nested. It suits forms, lists, and anything with more than one field, and a scope can return it as-is:

```js
app.scope('cart', () => {
  const cart = reactive({
    items: [{ name: 'Mug', qty: 1 }],
    get count() {
      return this.items.reduce((sum, item) => sum + item.qty, 0);
    },
  });

  return {
    cart,
    add() {
      cart.items.push({ name: 'Pen', qty: 1 });
    },
  };
});
```

```html
<div data-rz-scope="cart">
  <button data-rz-on="click: add">Add a pen</button>
  <span data-rz-text="cart.count"></span>
</div>
```

#### Getters and methods

Getters on a reactive object, like `count`, are cached: they recompute only when something they read changes, just as they do in stores. For caching to work reliably, keep getters pure—meaning they compute a value from reactive state and do nothing else:

- **Only read and return:** Don't change state, send a request, or touch the DOM in a getter. A cached getter doesn't run on every read, which leaves side effects happening at unpredictable times or not at all. Put it in a method or an `effect()`.
- **Only read reactive values:** Rouse can't see a change to a plain variable, `Date.now()`, or a DOM property, so a getter that reads one can keep returning a stale result.

When a value must be calculated on every read, such as one that depends on the current time, write a method instead. Methods are never cached, though a binding that calls one still updates only when the reactive state it reads changes.

#### Proxy behavior and limits

- **Destructuring:** Reactivity lives in the proxy, not in the values you read out of it. `const { items } = cart` still tracks changes because `items` is a proxy itself, whereas copying a primitive (`const total = cart.count`) takes a static snapshot that never updates.
- **Supported types:** Only plain objects and arrays are proxied. `Map`, `Set`, `Date`, and class instances are returned as-is, and mutations inside them won't trigger updates.
- **Lazy and stable:** Proxying is lazy, with nested objects becoming reactive on first read. It is also stable: `reactive(x)` always returns the same proxy for a given target, and passing an existing proxy returns it unchanged.
- **Arrays:** Array mutators (`push`, `splice`, `sort`, and so on) notify once per call, and iteration methods (`map`, `find`, `forEach`) pass reactive proxies into their callbacks.

### Signals

Most state belongs in `reactive()`. A signal is for a standalone value with no enclosing object—or for data you want to store without a proxy. Call a signal with no arguments to read it, and pass an argument to write to it. Because a signal is a function, you can pass it around and any caller will read its latest value, whereas copying a primitive off a reactive object only captures a static snapshot.

```js
// One value for the whole page, shared by every scope that reads it
const online = signal(navigator.onLine);
window.addEventListener('online', () => online(true));
window.addEventListener('offline', () => online(false));

app.scope('network', () => ({
  get online() {
    return online();
  },
}));
```

```html
<p data-rz-scope="network" data-rz-attr="hidden: online">You're offline.</p>
```

#### Exposing signals in a scope

In a scope, wrap a signal in a getter so bindings stay reactive—and add a matching setter if `rz-model` needs to write to it:

```js
const query = signal('');

app.scope('search', () => ({
  get query() {
    return query();
  },
  set query(v) {
    query(v);
  },
}));
```

Avoid returning `{ query: query() }`, which takes a static snapshot that never updates. Returning the bare `query` signal is also a mistake: a binding calls any function it reads and passes it an argument, which overwrites the signal's value.

#### Storing unproxied values

A signal stores exactly what you give it, without wrapping it in a proxy. This is useful for large datasets that you replace wholesale, or for objects passed to APIs that reject proxies, such as `structuredClone()`. Because signals detect updates via strict inequality (`!==`), you must replace the value (`items([...next])`) rather than mutating it in place.

### Computeds

`computed(fn)` derives a value from reactive state and caches the result. Call the returned function with no arguments to read it. It is lazy: it recomputes only after a dependency read inside `fn` changes, and only when something actually reads the computed value. Keep `fn` pure, with no side effects.

If `fn` throws, the error is cached too—every subsequent read re-throws the same error until one of its dependencies changes. Getters on reactive objects and stores share these exact caching and error rules.

#### When to use `computed()` vs. a getter

When a derived value belongs to a single reactive object, define a getter directly on that object. Reach for `computed()` when a derivation combines multiple sources (such as a store and local scope state) or has no enclosing object to live on:

```js
const shop = app.store('shop', { price: 20 });

app.scope('order', () => {
  const order = reactive({ quantity: 1 });
  const total = computed(() => order.quantity * shop.price);

  return {
    get total() {
      return total();
    },
    add() {
      order.quantity++;
    },
  };
});
```

Note that a getter on a **plain** object—like `get total()` on the returned scope object above—is not cached and runs on every read. That makes it ideal for lightweight pass-throughs, while expensive calculations belong inside a `computed()` or a `reactive()` getter.

### Effects

An effect is code that runs immediately, and again whenever the reactive state it depends on changes. Use one to handle what bindings can't, such as logging, starting a timer, or calling a third-party library.

Rouse provides two forms:

1. **Combined:** `effect(fn)` automatically tracks every reactive value read inside `fn` and re-runs whenever any of them change.
2. **Split:** `effect(compute, apply)` separates dependency tracking from side effects. `compute` tracks which reactive values trigger the effect, while `apply` runs untracked to update external state. Use it when what you watch differs from what you update, as with `document.title`, the URL, or a chart library.

```js
const inbox = reactive({ unread: 2, total: 40 });

// Combined: re-runs when either field changes
effect(() => {
  console.log(`${inbox.unread} unread of ${inbox.total}`);
});

// Split: re-runs only when unread changes
effect(
  () => inbox.unread,
  (unread) => {
    // total is read here, but changing it won't re-run the effect
    document.title = `${unread} unread of ${inbox.total}`;
  },
);
```

In the split form, Rouse calls `apply(val, prev, stop)` right away, and again whenever `compute` returns a different value (`!==`):

- **`val`** is what `compute` just returned.
- **`prev`** is the value from before, or `undefined` on the first call.
- **`stop()`** cancels the effect, even from the first call.

To react only to changes, pass `{ defer: true }`, an option available only in the split form. Rouse skips the first call, and the next one receives the initial value as `prev`:

```js
const page = signal(1);

// A signal can be passed as compute, without wrapping it in a function
effect(
  page,
  (val, prev) => console.log(`Page ${prev} to ${val}`),
  { defer: true },
);

page(2); // Logs "Page 1 to 2"
```

#### Cleanup

Either form can clean up after itself. If `fn` or `apply` returns a function, Rouse runs it before every re-run and when the effect stops. Reads inside the cleanup function are untracked, and non-function return values are ignored:

```js
effect(() => {
  const id = setInterval(tick, state.delay);
  return () => clearInterval(id);
});
```

#### Lifecycle

`effect()` returns a stop function. Whether you need to call it depends on where the effect is created:

- **During scope setup or `connect()`:** Stops automatically when the scope ends.
- **Inside another effect:** Stops before the outer effect re-runs, and when the outer effect stops.
- **Elsewhere (event handlers, timers, or after an `await`):** Must be stopped manually—for example, with `term.addEventListener('abort', effect(fn))` using `term` from the [setup context](#setup-context). After an `await`, the scope may already be gone, so check `term.aborted` before creating the effect.

#### Error handling

If `fn`, `compute`, `apply`, or a cleanup function throws, Rouse passes the error to `reportError()`, so it surfaces as an uncaught error in the console and triggers `window.onerror`. Neither the `effect()` call nor the write that triggered it throws, which means other effects and bindings keep updating, and an early error (such as reading unloaded data during setup) doesn't stop the scope from binding.

The failing effect remains subscribed and will run again on the next change. Catch errors inside the callback if you need custom recovery.

### Batching

Each write to reactive state runs its dependent effects immediately, meaning two consecutive writes can run the same effect twice. That rarely matters unless an effect does heavy work or you reorder keyed `rz-render` items across multiple writes (see [keys](#keys)). When several writes should land together, wrap them in `batch(fn)` so effects wait until `fn` returns and then run once:

```js
const person = reactive({ first: 'Charlie', last: 'Brown' });

// Logs "Charlie Brown" immediately
effect(() => console.log(`${person.first} ${person.last}`));

// Logs "Lucy van Pelt" once, rather than "Lucy Brown" first
batch(() => {
  person.first = 'Lucy';
  person.last = 'van Pelt';
});
```

You can nest batches: effects and DOM updates wait until the outermost one returns. Reads inside `fn` still reflect the latest written values, and `batch()` returns whatever `fn` returns. Built-in store operations—such as sync responses, deposits, `update()`, and `revert()`—are already batched automatically.

#### Async and error behavior

- **Keep `fn` synchronous:** `batch()` only groups writes during its synchronous execution; any writes after an `await` run unbatched.
- **Errors don't roll back writes:** If `fn` throws, earlier writes still remain in place, their dependent effects still flush, and the error propagates to the caller.

### Persistence

Both `reactive()` and `app.store()` accept persistence options to save state to Web Storage across page loads (see [persisted stores](#persisted-stores) for store-specific behavior):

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

Set `persist` to `'local'` (`localStorage`) or `'session'` (`sessionStorage`), paired with a `persistKey` that is used verbatim as the storage key. Both options are required together—passing only one throws an error. Because Web Storage is shared across your entire origin, choose a key that is stable across loads and unique to this piece of state (such as `'myapp:game'`). Having two active owners share the same key on one page logs a dev warning.

Only an object's first `reactive()` call reads these options. Passing them on a later call, with an existing proxy, or with a non-plain value (such as a primitive, class instance, or `Map`) logs a dev warning and skips persistence.

#### Restoring

Restoration happens before anything observes the state, so it triggers no effects. What you end up with depends on what was previously saved:

- **Nothing saved:** Your initial value stays intact.
- **An object:** Its top-level fields overwrite yours. A new top-level field you add later keeps its default value, whereas a saved nested object replaces your entire nested object. Getters and methods are never overwritten.
- **An array:** It replaces your initial array completely.
- **Corrupt data or mismatched type:** Your initial value stays intact, Rouse logs an error, and the first save overwrites the stored entry.

#### Saving

Rouse saves once immediately upon creation, then again after a mutation at any depth. It serializes data fields as JSON once per task, so a handler that makes multiple writes triggers only a single storage write. Because of that first save, a new default in a later deploy doesn't reach returning visitors, even ones who never changed the old value. Getters and methods are never saved and never trigger a save.

If storage is blocked or full, Rouse logs an error and retries on future changes. Both restore and save errors are logged in production as well as development.

#### Lifecycle and cleanup

How long persistence stays active depends on how the state was created:

- **Stores:** A persisted store saves until you call `app.stores.remove()` or `app.destroy()`, regardless of where it was created.
- **Reactive objects:** A persisted `reactive()` object stops saving when an `effect()` created in the same place would stop: with the scope if created during setup or `connect()`, and before the outer effect re-runs if created inside one. Otherwise it saves for as long as the page is open. Any pending save is written immediately when saving stops.

Rouse never deletes storage entries automatically; remove them manually when you're done with them:

```js
localStorage.removeItem('myapp:game'); // or sessionStorage
```

## Scopes

A scope adds state and behavior to one part of a server-rendered page, such as a filter that narrows a list, a form that tracks a draft, or a widget that has to be cleaned up when it leaves the page. You write a setup function that returns state and methods, and the directives in that part of the page refer to them by name.

Register the setup once with `app.scope(name, setup)` before calling `app.start()`, and every element that names it in `data-rz-scope` gets its own instance. Instances are mounted as their elements appear and torn down as they're removed, including in HTML your server swaps in later.

```js
import { reactive } from 'rousejs';

app.scope('search', ({ app, term }) => {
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

  return {
    state,
    run,
    clear() {
      state.query = '';
      state.results = [];
    },
    // render.index is the clicked row
    remove({ render }) {
      state.results.splice(render.index, 1);
    },
  };
});
```

The markup inside `data-rz-scope="search"` names the keys the setup returned: `state.query`, `state.results`, `run`, `clear`, `remove`. Methods receive a [handler context](#handler-context), which is how `remove` knows which row was clicked.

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

The object returned by a setup isn't reactive itself. For the UI to update when a value changes, keep that value in `reactive()` state or a `signal` (see [reactivity](#reactivity)).

### Setup context

The setup function receives one argument: `{ host, app, term }` (`ScopeCtx`).

| Member | What it is | Use it to |
| --- | --- | --- |
| `host` | The `rz-scope` element | Read `host.dataset` parameters, or target `app.on(host, …)` |
| `app` | The app the scope is mounted in | Call `app.fetch`, `app.on`, `app.stores`, … (see [app members](#app-members)) |
| `term` | An `AbortSignal`, aborted on teardown | Pass `signal: term` to `app.on`, `app.fetch`, `app.sse`, and `app.interceptor` so they end with the scope |

If setup throws or is async, Rouse reports the error, leaves the region's bindings unattached, and doesn't run the scope's [lifecycle hooks](#lifecycle-hooks). Network directives such as `rz-fetch` attach separately, so they still send requests, but without any data from the scope.

### Lifecycle hooks

`connect()` and `disconnect()` are optional methods on the returned object. Both are called with `this` as that object, and with no arguments.

| Hook | Runs | Order |
| --- | --- | --- |
| `connect()` | Once per instance, after everything in the scan is attached | setup -> bind -> `connect()` -> `rz:scope:connect` |
| `disconnect()` | On teardown: the host is removed or moves to another app, or `app.destroy()`. Skipped if the scope never connected | `term` aborts -> bindings detach -> `disconnect()` -> `rz:scope:disconnect` |

Rouse mounts scopes as it scans the page at startup, and again for markup added later. Every scan follows this order:

1. **Stores:** Stores declared in markup are created.
2. **Outer bindings:** Directives outside the new scopes bind. In markup inserted into an existing scope, they bind to that scope.
3. **Scope setup:** Each scope runs setup, then binds the directives inside it. Scopes go in document order, so an outer scope is bound before the ones it contains.
4. **Network:** Network directives (`rz-fetch`, `rz-push`, `rz-pull`, and `rz-sse`) attach.
5. **Connect:** Each scope connects, in the same order: `connect()`, then `rz:scope:connect`.
6. **Triggers:** Triggers that are already satisfied fire: a `media` query that matches, and `ready`. On page load, `ready` waits for `rz:app:ready`, one frame later.

Setup therefore runs before its own region is bound, and before later scopes are set up. By `connect()`, every directive in the scan is attached, in this scope and all the others. Work that needs bound DOM belongs there, such as measuring, focusing, or mounting a third-party widget. Dispatch events and write to stores there too, since listeners added in markup or during setup are attached by then. If either hook throws, Rouse logs the error and still completes the mount or teardown.

```js
// Markup: <textarea data-rz-model="state.body"></textarea>
app.scope('editor', ({ host }) => {
  const state = reactive({ body: 'First draft' });
  let editor;

  return {
    state,
    connect() {
      // rz-model has filled the textarea by now, so the widget starts with its text
      editor = createEditor(host.querySelector('textarea'));
    },
    disconnect() {
      editor?.destroy();
    },
  };
});
```

Markup your code inserts after setup binds on its own, on the next microtask. If the same code needs to read what those bindings wrote right away, `await Promise.resolve()` after inserting the markup.

```js
app.scope('note', ({ host }) => {
  const state = reactive({ title: 'Untitled' });

  return {
    state,
    async rename() {
      host.insertAdjacentHTML('beforeend', '<input data-rz-model="state.title">');
      const input = host.lastElementChild;

      // The input is still empty here, so wait for rz-model to fill it
      await Promise.resolve();
      input.select();
    },
  };
});
```

Effects created during setup or `connect()` stop with the scope on their own (see [effects](#effects)). For other cleanup, reach for `signal: term` first, since teardown aborts it even when setup failed partway or the scope never connected. Keep `disconnect()` for undo work `term` can't reach, such as a widget's own `destroy()`.

Moving the host within the app keeps the instance, so setup and hooks don't run again. Moving the host into another app—or reinserting it after an `await` or in a later event—tears it down and runs setup again.

### Communicating between scopes

Scopes are encapsulated. A bare path resolves against the nearest enclosing scope and never reaches into an outer one, even when scopes are nested. To share state or methods between scopes, use a [store](#stores). To tell another scope that something happened, send a DOM event with `dispatch(el, name, detail)`:

```js
import { dispatch } from 'rousejs';

app.scope('product', () => ({
  add({ el }) {
    dispatch(el, 'item-added', { quantity: 1 });
  },
}));
```

The event bubbles from `el`, so a directive on `el` or one of its ancestors hears it without a modifier. From anywhere else, listen on the app root with the `root` modifier:

```html
<!-- The cart's `add` method reads e.detail.quantity -->
<div data-rz-scope="cart" data-rz-on="item-added|root: add">…</div>
```

Or listen in code with `app.on`, which uses the app root by default:

```js
app.scope('cart', ({ app, term }) => {
  const state = reactive({ count: 0 });
  const onAdded = (e) => { state.count += e.detail.quantity; };

  // signal: term removes the listener when the scope is torn down
  app.on('item-added', onAdded, { signal: term });

  return { state };
});
```

### Deferring work

Scopes are set up as Rouse scans the page, so keep setup light. When part of a region is costly, or may never be needed, defer that part and let the rest bind right away.

Content from the server can wait behind a [trigger](#trigger-sources). This placeholder requests the comments when it scrolls into view. Any scopes in the response are set up as it's inserted, so their work is deferred along with the markup:

```html
<div data-rz-fetch="intersect|once: /comments" data-rz-place="innerHTML"></div>
```

Markup that's already on the page can wait in a `<template>`. [Render](#render) it when it's needed, such as after a click. Until then, its content isn't rendered, its scope isn't set up, and its requests aren't sent:

```html
<div data-rz-scope="report">
  <button data-rz-on="click: toggle">Details</button>
  <template data-rz-render="state.open">
    <section data-rz-scope="details">…</section>
  </template>
</div>
```

When `state.open` becomes false, `rz-render` removes the region and tears down its scope. Rendering it again runs setup from scratch.

For work in JavaScript, listen for a trigger with `app.on`:

```js
app.scope('chart', ({ host, app, term }) => {
  // The scope binds right away; only the drawing waits
  app.on(host, 'intersect', () => drawChart(host), { once: true, signal: term });

  return {};
});
```

An [effect](#effects) created in that callback starts after setup has finished, so it doesn't stop with the scope. Stop it when `term` aborts.

## Stores

Stores hold shared, app-wide state—anything that needs to outlive a single region of the page, sync with your server, or share behavior between scopes. Any directive in your app can reach a store by prefixing its name with `@` (`@cart.items`, `click: @ui.openMenu`).

### Creating a store

Create a store with `app.store()` before calling `app.start()`, or [declare it in markup](#declarative-stores). Any part of the page can then read or change it. Here the header shows a cart that a scope elsewhere adds to:

```js
app.store('cart', {
  items: [],
  get total() {
    return this.items.reduce((sum, item) => sum + item.price, 0);
  },
  clear() {
    this.items = [];
  },
});

app.scope('product', ({ app, host }) => {
  const cart = app.stores.get('cart');

  return {
    add() {
      cart.items.push({ price: Number(host.dataset.price) });
    },
  };
});
```

Under the hood, a store is a single reactive object containing plain data, getters, and methods. Getters like `total` act as cached computeds, so keep them pure (see [reactive proxies](#reactive-proxies)). Inside a method like `clear`, `this` is the store (see [handler context](#handler-context)). A change the scope makes to the cart shows up wherever markup reads `@cart`:

```html
<header>
  Cart: <span data-rz-text="@cart.items.length"></span> items,
  $<span data-rz-text="@cart.total"></span>
  <button data-rz-on="click: @cart.clear">Empty</button>
</header>

<article data-rz-scope="product" data-price="12">
  <button data-rz-on="click: add">Add to cart</button>
</article>
```

`app.store(name, data, config?)` returns the reactive store itself, the exact same reference as `app.stores.get(name)`, and throws if the name is taken. Keep dots out of the name. Markup and `edit` triggers read a dot as a path, so `@a.b` means field `b` of store `a`, and a store named `a.b` is reachable only through `app.stores`.

The root state must be a plain object, so passing an array, class instance, `Map`, or `Date` throws. Server responses and deposits change data fields only, which leaves getters and methods as you defined them. Getters and methods stay local during a sync too, since only JSON-serializable data goes over the wire. A value with a `toJSON()` method serializes as its return value (a `Date` becomes an ISO string), while other non-plain objects such as `Map` or `Set` serialize as `{}`.

### Declarative stores

You can declare a store directly in HTML with `<script type="application/json" data-rz-store="name">`. To sync it with your server, add an endpoint after the name, as in `data-rz-store="name: /endpoint"`, which needs the [sync plugin](#the-sync-plugin). Rouse parses the script during `app.start()`, or whenever a matching script is inserted into the DOM later. The script's text content provides the initial state and must be a JSON object (an empty body initializes the store as `{}`). Invalid JSON logs an error—even in production—and skips creating the store.

```html
<!-- A server re-render can swap this script to re-seed the store -->
<script type="application/json" data-rz-store="cart: /api/cart">
  { "items": [] }
</script>
```

With the sync plugin, `rz-headers` and `rz-request` on the script configure its pushes and pulls (see [configuring requests](#configuring-requests)).

#### Re-declaring a script

Because the `<script>` element acts as the store's declaration, swapping it out with a new script of the same name re-declares the store in place:

- **Data:** The new JSON body replaces the current state, becomes the new `revert()` target, discards any unsaved edits, and marks the store clean. (If the new script has an empty body, existing data is preserved and only the config updates.)
- **Config:** With sync enabled, the endpoint, `rz-headers`, and `rz-request` options are read from the new script. Any option omitted from the new script is cleared—even if it was previously set via `app.stores.config()`—though JS-only options like `signal` and `mode` are preserved.

The store outlives its script. Removing the `<script>` tag doesn't delete it, since only `app.stores.remove(name)` does that. Directives bind to the store rather than the element. `@cart` bindings keep working across a re-declaration. A second `<script>` with the same name is ignored with a dev warning if the original is still on the page, or if `app.store()` created the store.

### Updating from the server

Data from the server merges into a store as a JSON Merge Patch (RFC 7396): omitted keys stay intact, nested objects merge recursively, arrays and primitives replace wholesale, and `null` deletes a key.

```html
<script type="application/json" data-rz-store="stats">
  { "views": 0 }
</script>

<!-- The response's JSON merges into the store -->
<button data-rz-fetch="click: /stats" data-rz-deposit="@stats">Refresh</button>
<span data-rz-text="@stats.views"></span>
```

| Source | How it reaches the store |
| --- | --- |
| Fetch response | `rz-deposit` on the element that sends the request |
| `Rouse-Deposit` [response header](#response-headers) | The server names the store for one response |
| Stream message | `rz-deposit` on an `rz-sse` element (needs the [sse plugin](#the-sse-plugin)) |
| Push or pull response | Automatic for a JSON body (needs the [sync plugin](#the-sync-plugin)) |
| Your own code | `app.stores.deposit(name, data)` |

Each of these names one whole store, so a nested path such as `@user.profile` is rejected. With the sync plugin, they differ in how they treat [unsaved edits](#unsaved-edits).

To replace a store's data instead of merging it, use `app.stores.update()`, or swap in a new store script (see [declarative stores](#declarative-stores)).

### Syncing with a server

With the [sync plugin](#the-sync-plugin), any store configured with an endpoint syncs as a whole unit. **Pushing** (`rz-push`, `app.stores.push`) sends the store as a `PATCH` request with `Content-Type: application/merge-patch+json`, while **pulling** (`rz-pull`, `app.stores.pull`) refreshes it via `GET`.

```js
const cart = app.store('cart', { items: [] }, { url: '/api/cart' });

cart.items.push({ id: 1, price: 5 }); // Local only; the store now reads dirty
await app.stores.push('cart'); // PATCH /api/cart with the whole store

// Or autosave on every edit instead of calling push manually:
app.on({ edit: 'cart' }, () => app.stores.push('cart'), { debounce: 400 });
```

To keep things declarative, define the store and its endpoint in a `<script>` tag and let `rz-push` handle saving on edit or click. The markup can also follow the sync through `@user::status`, a read-only [status object](#store-status) the plugin keeps for each store:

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
```

Of the `Rouse-*` [response headers](#response-headers), a push or pull honors only `Rouse-Trigger`. Failures are reported as described in [request errors](#request-errors).

#### Pushing

`application/merge-patch+json` is only a default. A `Content-Type` in the store's headers (`rz-headers` or the `headers` option) or in the push options replaces it. One in the app's `headers` doesn't, since an app-wide `Content-Type` is meant for fetches.

A push carries the whole store, and a server applying it as a merge patch keeps any key the body leaves out. That means a key you `delete` locally stays on the server. The store still reads clean after the push, and the key returns with the next response that includes it, such as a pull. To delete a field on the server, set it to `null`.

#### Configuring requests

With the sync plugin enabled, the `config` argument of `app.store()` accepts `url` along with standard request options like `headers`, `timeout`, and `credentials`. A store declared in markup takes the same settings from `rz-headers` and `rz-request` on its script. Either way, they apply to every push and pull:

```js
app.store('cart', { items: [] }, {
  url: '/api/cart',
  headers: { 'X-CSRF-Token': '8f3a' },
  timeout: 5000,
});
```

```html
<!-- The same store declared in markup -->
<script
  type="application/json"
  data-rz-store="cart: /api/cart"
  data-rz-headers="X-CSRF-Token: 8f3a"
  data-rz-request="timeout: 5s"
>{ "items": [] }</script>
```

Each option, and each header, comes from the first of these that sets it:

1. the `push()` or `pull()` options
2. `app.stores.config()`
3. the store's own config, from `app.store()` or its script
4. the app config

An `abort-key` applies to pulls only.

A push or pull from an `rz-push` or `rz-pull` element reads `rz-indicator` and `rz-disable` from that element, as a fetch does. One started from code, such as `app.stores.push()`, reads them from the store's `<script>` instead. For a store created in JavaScript, which has no script, pass `indicator` in the push or pull options to show one.

#### Unsaved edits

A pull never clobbers a top-level key that has unsaved local edits. When those edits predate the pull, the key keeps its local value, remains dirty, and updates its `revert()` target to the incoming server value. Rewriting that key in `rz:store:patch:before` won't override it. If you want the server to win, call `app.stores.revert(name, key)` inside an `rz:store:patch` listener:

```js
// The server's stock count wins, even over an unsaved edit
app.on('rz:store:patch', (e) => {
  const { storeName, operation } = e.detail;
  if (storeName === 'product' && operation === 'pull') {
    app.stores.revert('product', 'stock');
  }
});
```

An edit made while a push or pull is in flight holds back the whole response. If the response has a JSON body, Rouse skips it and fires `rz:store:patch:skipped` instead of `rz:store:patch`. A response with no body, such as a `204`, has nothing to skip, so `rz:store:patch` still fires. Either way, `rz:store:patch:before` fires first, and canceling it suppresses both.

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

A push made while a request is in flight waits. If that request succeeds and unsaved changes remain, Rouse sends a single follow-up push, and if it fails, the follow-up is dropped. Waiting `push()` calls resolve once nothing is in flight or left to send. Pulls don't queue: an `rz-pull` trigger is dropped while a request is in flight, and a second `app.stores.pull()` replaces the first.

A push counts as saved on any `2xx` response that parses, whatever it contains, so report a failed save with an error status. A failed push keeps your local state intact and dirty, and `status.error` records the failure. To roll back automatically, listen for the error:

```js
app.on('rz:push:error', (e) => app.stores.revert(e.detail.storeName));
```

#### Store status

When using the sync plugin, every store exposes a reactive, read-only status object via `@name::status` in markup or `app.stores.status(name)` in JavaScript. The status object has the following fields:

| Field | Value |
| --- | --- |
| `syncing` | `'push'` or `'pull'` while a request is in flight, otherwise `false` |
| `error` | `{ code, message }` from the last failed push or pull, or `null` (clears automatically when the next request starts) |
| `lastSync` | Timestamp (`ms`) of the last successful push, applied pull, or deposit, or `0` if none has happened yet |
| `dirty` | `true` whenever the store has local edits the server hasn't confirmed |
| `dirtyRoots` | An object keyed by each dirty top-level property (e.g., `dirtyRoots.items`), rather than an array—use `Object.keys()` to list them |

Directives read these fields like any other store path:

```html
<!-- `cart` is a store with an endpoint -->
<button
  data-rz-push="click: @cart"
  data-rz-attr="disabled: @cart::status.syncing"
>Save</button>

<template data-rz-render="@cart::status.dirty">
  <span>Unsaved changes</span>
</template>

<!-- Has the class while the `items` key has unsaved edits -->
<fieldset data-rz-class="changed: @cart::status.dirtyRoots.items">…</fieldset>

<!-- Empty until a push or pull fails -->
<p data-rz-text="@cart::status.error.message"></p>
```

### Persisted stores

Pass `persist` and `persistKey` in `config` to back a store with Web Storage (see [persistence](#persistence)). Calling `app.stores.remove()` or `app.destroy()` stops future saves without wiping the stored entry. A store declared in markup (`<script data-rz-store>`) can't be persisted.

A persisted store can't also have an endpoint. With sync, combining `persist` with `url` in `app.store()` or `app.stores.config()` throws, because the server and the saved copy would both claim the state on load. You can still run a one-off sync by passing a URL:

```js
app.stores.pull('prefs', { url: '/api/prefs' });
```

The pull keeps edits made since the page loaded, as any pull does, and its result is saved. Edits restored from storage count as synced, though, and the pull replaces them.

### Store manager methods

`app.stores` is a manager object—not a plain dictionary of stores—used to inspect, sync, and manipulate stores by name. Methods marked *sync* require the [sync plugin](#the-sync-plugin).

| Method | Returns | Notes |
| --- | --- | --- |
| `get(name)` | The store, or `undefined` | Returns the same reactive object that `@name` reads in markup and `app.store()` returns. Mutating it updates bindings and marks the store dirty. Declarative `<script>` stores become available once `start()` runs. |
| `snapshot(name)` | Plain deep copy of current data | Strips reactivity, getters, and methods so the result is safe to serialize. Calls `toJSON()` where available (a `Date` becomes an ISO string) and converts other non-plain objects (`Map`, `Set`) to `{}` with a dev warning. |
| `update(name, state)` | The store | Replaces the store's data without sending a request. With sync, the new data becomes the `revert()` baseline and reads clean, so autosave never sends it. Use it only for data the server already holds, such as a server render. Throws if the store doesn't exist or `state` isn't a plain object. |
| `deposit(name, payload, options?)` | `boolean` (`false` if missing or canceled) | Merges `payload` using JSON Merge Patch, matching `rz-deposit`. With sync, deposited keys are marked clean while any other unsaved edits stay dirty. `options.operation` (`'fetch'` by default, or `'sse'`) sets `operation` on `rz:store:patch:before` and `rz:store:patch`, while `options.response` reaches only `rz:store:patch`. |
| `remove(name)` | `void` | Unregisters the store. Existing JS references continue working locally, but stop syncing and no longer fire `edit` triggers. |
| `status(name)` *sync* | The store's status, or `undefined` | Returns the same reactive object as `@name::status` (see [store status](#store-status)). |
| `isDirty(name, root?)` *sync* | `boolean` | Returns `true` if the store—or a specific top-level `root` key like `'items'` (not a nested path)—has unsynced edits. Updates on the microtask after an edit. |
| `baseline(name)` *sync* | Plain deep copy of last synced data | The reference state that `revert()` restores and dirty checks compare against. Follows the same serialization rules as `snapshot()`. |
| `push(name, options?)`,<br>`pull(name, options?)` *sync* | `Promise<void>` (never rejects) | Syncs the store; inspect `status(name).error` to check for failures. `push()` waits for any request in flight (see [concurrent and failed requests](#concurrent-and-failed-requests)). `pull()` does nothing during a push. `options` override the store's config for one request. |
| `revert(name, path?)` *sync* | `boolean` (`true` if anything changed) | Rolls back to the last synced baseline, or restores a single field/branch when `path` is provided. |
| `commit(name)` *sync* | `void` | Marks the current local state as synced without making a network request. Useful when data reached the server out-of-band. |
| `config(name, partial)` *sync* | `void` | Merges `partial` into the store's sync options (`url`, `headers`, `timeout`, etc.). Headers merge per key, so setting one keeps the others, including the store script's `rz-headers`, and `null` removes one. Throws if `url` is set on a persisted store. |

## Render

Most markup in a Rouse app comes from the server. `rz-render` is for the parts that come from client state instead: a list the user edits, a filtered view, or a message that appears when there's nothing to show. Add it to a `<template>`, or a `<defs>` inside SVG (see [SVG](#svg)), and Rouse stamps out instances of the template to match a value, updating them as the value changes.

```js
// A store rather than a scope: the form, list, and message all reach it
// through `@todos`, with no element needed to wrap them.
app.store('todos', {
  items: [{ id: 'a1', title: 'Water the plants', done: false }],
  draft: '',
  get isEmpty() {
    return this.items.length === 0;
  },
  add() {
    if (!this.draft) {
      return;
    }
    this.items.push({ id: crypto.randomUUID(), title: this.draft, done: false });
    this.draft = '';
  },
  remove({ render }) {
    this.items.splice(render.index, 1);
  },
});
```

```html
<form data-rz-on="submit|prevent: @todos.add">
  <input data-rz-model="@todos.draft">
  <button>Add</button>
</form>

<ul>
  <!-- One <li> per todo; `data-rz-key` keeps each row with its item -->
  <template data-rz-render="@todos.items" data-rz-key="id">
    <li>
      <span data-rz-text="~item.title"></span>
      <button data-rz-on="click: @todos.remove">Delete</button>
    </li>
  </template>
</ul>

<!-- Both elements render only while the list is empty -->
<template data-rz-render="@todos.isEmpty">
  <p>Nothing to do.</p>
  <a href="/templates">Start from a template</a>
</template>
```

As shown in the example above, a `<template>` or `<defs>` doesn't require a single root element. It can hold one or more top-level elements, and rendering works the same either way.

### Inside an instance

Inside each instance, `~item` points to that instance's value, while bare paths and `@store` paths resolve just as they do outside the template. `~item::index` and `~item::position` give its zero-based and one-based place, and work in every [render mode](#render-modes).

A method called from inside an instance receives the item and its position as `render.item` and `render.index`, which is how `remove` above knows which row was clicked (see [handler context](#handler-context)). `rz-model` can also write to a field of the item, and `rz-send` adds the item to a request:

```html
<template data-rz-render="@todos.items" data-rz-key="id">
  <li>
    <span data-rz-text="~item::position"></span>.
    <input type="checkbox" data-rz-model="~item.done">
    <span data-rz-text="~item.title"></span>
    <button
      data-rz-fetch="click: POST /todos/archive"
      data-rz-send="~item"
    >Archive</button>
  </li>
</template>
```

Because a request URL is literal text, send the item as above to tell the server which row triggered the request.

`rz-model` can't replace the item itself, so `data-rz-model="~item"` warns and writes nothing. Make the items of an editable list objects rather than strings. The index and position are read-only too: `rz-model` can't write them and `rz-send` doesn't send them.

#### Nesting and layout

A template can hold another `rz-render`, such as `data-rz-render="~item.tags"`. Inside the inner one, `~item` is the tag, and the outer item is out of reach. That applies to a conditional too: inside `<template data-rz-render="open">`, `~item` is `true`.

Any element in an instance can also have a [scope](#scopes), including a top-level one. Bare paths then read that scope's state, while `~item` is still the instance's item:

```js
import { reactive } from 'rousejs';

app.scope('todo-row', () =>
  reactive({
    collapsed: true,
    toggle() {
      this.collapsed = !this.collapsed;
    },
  }),
);
```

```html
<template data-rz-render="@todos.items" data-rz-key="id">
  <li data-rz-scope="todo-row">
    <!-- `toggle` and `collapsed` belong to the scope; `~item` is the todo -->
    <button data-rz-on="click: toggle" data-rz-text="~item.title"></button>
    <p data-rz-attr="hidden: collapsed" data-rz-text="~item.notes"></p>
  </li>
</template>
```

Each row gets its own `collapsed`. When an item leaves the list, its instance is removed along with its bindings and scopes.

Rouse inserts instances right after the `<template>`, in order. It only adds and removes the elements it creates. If the server already rendered the same list there, those rows stay, and every item shows twice. Have the server send the items as data instead, such as in a [store script](#declarative-stores).

### Render modes

`rz-render` adapts its behavior based on the type of value you bind to it:

| Value | Renders | `~item` |
| --- | --- | --- |
| Array | One instance per item | The item (of any type) |
| Plain object | One instance | The object itself |
| Number | `n` instances, floored; negative or non-finite renders none | The number, in every instance |
| Boolean, or any other value | One instance while truthy, none while falsy | The evaluated value |

Because the value's type picks the mode, a common shortcut backfires: `@todos.items.length` is a number, so a message bound to it shows once per todo. Bind a getter that returns a boolean. Each branch needs its own, because there's no `else` or `!` (`!@todos.isEmpty` renders nothing, without a warning).

```js
app.store('todos', {
  items: [],
  get isEmpty() {
    return this.items.length === 0;
  },
  get hasItems() {
    return this.items.length > 0;
  },
});
```

```html
<template data-rz-render="@todos.isEmpty">
  <p>Nothing to do.</p>
</template>

<template data-rz-render="@todos.hasItems">
  <p>Check off what you finish.</p>
</template>
```

An object renders once, with the object as `~item`. Use that for something that may not exist yet, since `null` renders nothing:

```html
<!-- `selected` is `null` until a user is picked -->
<template data-rz-render="@users.selected">
  <h2 data-rz-text="~item.name"></h2>
</template>
```

A `Set` or `Map` is neither an array nor a plain object. It renders once even when empty, and adding to it doesn't re-render. Keep lists in arrays.

### Keys

`rz-key` on the `<template>` names a field on each item, as a dot path without `~item` (`id`, `user.id`). Instances are matched to items by that value across re-renders. Without it, they're matched by position. DOM state such as focus, input values, or a running transition stays at its index when items reorder. Key any list that reorders, filters, or is refetched.

```html
<!-- Text typed in a box stays with its member when the list reorders -->
<template data-rz-render="@team.members" data-rz-key="user.id">
  <li>
    <span data-rz-text="~item.user.name"></span>
    <input placeholder="Note">
  </li>
</template>
```

A keyed instance that moves keeps its DOM nodes and input values. It keeps focus and running CSS transitions only in browsers with `moveBefore()`. Move an item in one write (reassigning the array, `sort()`, `reverse()`) or inside `batch()`, because a two-step move such as `items.push(items.shift())` removes the item first and rebuilds its instance.

An item whose key is missing or `null` is keyed by position, and one whose key duplicates an earlier item's isn't rendered at all. Either way, the only sign is a dev warning. Give client-created items a key once, at creation, and never generate one in a getter:

```js
items.push({ id: crypto.randomUUID(), text });
```

Only objects have fields, which means a list of strings or numbers can't be keyed. Naming `rz-key` for one warns, and Rouse matches it by position. That's fine for plain text. If the instances hold inputs or their own scope state, make each item an object with an `id`.

### Selected items

`selection()` tracks which items in a list are selected, expanded, or active, without writing that state into your data. Return one from a scope's setup function. Its item methods take the [handler context](#handler-context), which lets a binding or a handler name them directly. That matters because a binding can't compare `~item::index` with a value.

`selection()` suits store data and multi-select UI. For a list built by a scope getter, a flag on each derived item (such as `~item.open`) can be enough, though the flag resets whenever the getter builds new item objects.

```js
import { selection } from 'rousejs';

app.scope('todo-list', ({ app }) => {
  const todos = app.stores.get('todos');
  const selected = selection({ key: 'id', multiple: true });

  return {
    selected,
    removeSelected() {
      todos.items = todos.items.filter((todo) => !selected.keys.includes(todo.id));
      selected.clear();
    },
  };
});
```

```html
<section data-rz-scope="todo-list">
  <button data-rz-on="click: removeSelected">Delete selected</button>
  <span data-rz-text="selected.keys.length"></span> selected

  <ul>
    <template data-rz-render="@todos.items" data-rz-key="id">
      <li data-rz-class="active: selected.isSelected">
        <button
          data-rz-on="click: selected.toggle"
          data-rz-text="~item.title"
        ></button>
      </li>
    </template>
  </ul>
</section>
```

A selection has the members below. When a binding or `rz-on` names an item method, as above, Rouse passes it `ctx`, the handler context:

| Member | What it does |
| --- | --- |
| `isSelected(ctx)` | Returns whether the item is selected. A change re-runs only the bindings whose result flips |
| `toggle(ctx)` | Selects or deselects the item, and returns whether it's now selected |
| `select(ctx)`, `deselect(ctx)` | Selects or deselects the item |
| `clear()` | Deselects every item |
| `set(keys)` | Replaces the selection from code |
| `keys` | The selected keys, in selection order. Reactive |

`selection()` takes an optional object with these options:

| Option | Default | Effect |
| --- | --- | --- |
| `multiple` | `false` | Selects items independently. Without it, selecting an item deselects the rest, and `set()` keeps the last key |
| `key` | Position | A field path that identifies an item (`'id'`). Without it, the selection stays on a position when the list reorders. Set it for a list that reorders or comes from a store, naming the same field as `rz-key` |
| `clearOn` | None | Clears the selection when the value it returns changes. Created during a scope's setup, it stops with the scope |

`clearOn` fires when its value changes (`!==`). A sync response or deposit that includes an array replaces it, so `clearOn: () => todos.items` clears after every round trip. Follow the value that picks the list instead, such as a filter or page.

```js
// Clears when the user picks another filter
selection({ key: 'id', clearOn: () => todos.filter });
```

An item without a key can't be selected and logs a dev warning. This includes items missing the `key` field, as well as any item-method call made outside `rz-render` (use `set()` instead). The methods don't use `this`, so you can pass them around on their own, and a selection can be a property of a `reactive()` object.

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

## Fetch requests

`rz-fetch` lets any element do what links and forms do: send data to the server and use the response, without a full page reload. On a link or form, it works with the `href`, `action`, `method`, and `enctype` you already wrote. Rouse takes the place of the native navigation or submission (see [links and forms](#links-and-forms)).

```html
<!-- GET /search?q=…: a field sends its own name and value -->
<input
  name="q"
  data-rz-fetch="input|debounce-[400ms]: /search"
  data-rz-place="innerHTML: #results"
>
```

Returned HTML goes where `rz-place` says: first the position, then a selector for the target (see [placing HTML](#placing-html)). Above, it replaces the content of another element on the page. When an element should show its own response, as a feed or a lazy-loaded section does, leave off the selector:

```html
<section data-rz-fetch="ready: /feed" data-rz-place="innerHTML"></section>
```

Without `rz-place`, returned HTML isn't placed at all, so an unexpected response can't overwrite a button's label or a form's fields. JSON works the same way: it merges into the store that `rz-deposit` names, and goes nowhere without it (see [updating from the server](#updating-from-the-server)). The server can name a destination itself, or override yours, with a response header (see [server responses](#server-responses)). A failed request is reported rather than thrown (see [request errors](#request-errors)).

### URL and method

Each `rz-fetch` entry is `trigger: [METHOD] [URL]`. The method and URL are both optional, and with neither, you write the trigger alone, without a colon. Rouse takes the URL from the first of these that provides one:

1. the pressed button's `formaction`
2. the `rz-fetch` value
3. the link's `href` or the form's `action`

So `submit: PUT` keeps the form's `action`. If none of them gives a URL, nothing is sent and Rouse warns. That includes a form with a missing or empty `action`, which the browser would submit to the page's own URL.

The method works the same way, and isn't case-sensitive:

1. the pressed button's `formmethod`
2. the `rz-fetch` value
3. the form's `method`
4. `GET`

```html
<!-- Trigger, method, and URL all written out -->
<button
  data-rz-fetch="click: POST /posts/7/like"
  data-rz-place="innerHTML: #likes"
>Like</button>
<span id="likes">12</span>

<!-- GET /help, from the link's href -->
<a href="/help" data-rz-fetch="click" data-rz-place="innerHTML: #panel">Help</a>

<!-- PUT /posts/7: the method changes, and the form keeps its action -->
<form action="/posts/7" method="post" data-rz-fetch="submit: PUT">…</form>

<!-- "Publish" posts to /posts, "Save draft" to /drafts -->
<form action="/posts" method="post" data-rz-fetch="submit">
  <button>Publish</button>
  <button formaction="/drafts">Save draft</button>
</form>
```

> Set `Vary: Rouse-Request` on both responses if one URL returns a full page to the browser and a fragment to Rouse (see [full pages and fragments](#full-pages-and-fragments)).

A relative URL, including a native `href` or `action`, resolves against the app's `baseUrl` (see [config options](#config-options)). With `baseUrl: '/api'`, `href="help"` requests `/api/help`, not the page the browser would open. A leading slash skips the base path. In an `rz-fetch` value, a URL that matches a method name, such as `query`, needs a leading `./` (e.g., `data-rz-fetch="click: ./query"`); otherwise it would be read as the method.

Put `rz-fetch` on the form rather than its button, so the browser validates the fields and Rouse sends them. A button with its own `rz-fetch` ignores `formaction` and `formmethod` (see [sending a form's fields](#sending-a-forms-fields)).

### Payload

The payload is the element's own values plus its `rz-send` sources. GET and HEAD send it as query parameters, replacing any value the URL already has for the same key. Other methods send it as a body, urlencoded unless you [declare another encoding](#body-encoding).

The element's own values depend on what it is:

- **A field** sends `{ name: value }` as a form would, so an unchecked checkbox sends nothing. A nameless field sends nothing either.
- **A form** sends what native submission would (`FormData`): its enabled fields, form-associated custom elements, `dirname` values, entries a `formdata` listener adds, and the submitter's name and value.
- **A fieldset** sends its enabled native fields only, without form-associated custom elements, `dirname` values, or `formdata` entries.
- **Any other element**, including a `<button>` with a `name` and `value`, has no values of its own, so it sends only its `rz-send` sources.

Each `rz-send` source brings its own keys:

- **A path** sends its value under its last segment: `user.name` arrives as `name`. If the value is an object, such as a `filters` property on the scope, it arrives nested under `filters`, which only JSON can carry.
- **A whole store or item** (`@prefs`, `~item`) sends its data fields at the top level, just as a push would. Getters are derived values, so they're left out unless you name one, as in `@cart, @cart.total`.
- **A `selector:` source** (`selector: #filters`) sends the enabled native fields it matches, including those inside a matched form or fieldset. Quote a selector list: `selector: '#a, #b'`. A form matched this way is read like a fieldset, not through `FormData`.
- **Inline JSON** sends its keys at the top level.

```html
<button
  data-rz-fetch="click: POST /export"
  data-rz-send='selector: #filters, {"format": "csv"}'
>Export</button>
```

An unset (`undefined`) source sends nothing. If two values share a name, only one is sent: an `rz-send` source replaces the element's own value, and a later source replaces an earlier one. In the example below, a `q` field in the `filters` store would replace what's typed in the input.

```html
<!--
With `user` and `filters` stores, this sends:
GET /products?q=lamp&region=eu&category=books&inStock=true
-->
<input
  name="q"
  data-rz-fetch="input|debounce-[400ms]: /products"
  data-rz-send="@user.region, @filters"
  data-rz-place="innerHTML: #results"
>
```

### Body encoding

A method with a body sends it in the encoding you declare. The encoding is provided by the first of these available sources:

1. `Content-Type` header (from any [header layer](#headers))
2. button `formenctype`
3. form `enctype`
4. `application/x-www-form-urlencoded`

Rouse never infers it from the payload. A form with a file input needs `enctype="multipart/form-data"`. A `Content-Type` that isn't JSON, urlencoded, or multipart sends a urlencoded body under that type, with a dev warning.

```html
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

The table shows how each value in the element's payload is sent. GET and HEAD query parameters follow the urlencoded column. An `app.fetch` `body` is [handled separately](#options-for-app-fetch).

| Value | JSON | urlencoded | multipart |
| --- | --- | --- | --- |
| String | Kept | Kept | Kept |
| Number, boolean | Kept, typed | String | String |
| Array | Kept | Repeated keys | Repeated keys |
| Nested object | Kept | Dropped, with a dev warning | Dropped, with a dev warning |
| `null`, `undefined` | `null` kept; an `undefined` key is omitted | Dropped | Dropped |
| File | Dropped, with a dev warning. A file input with nothing selected drops silently | Its name, with a dev warning | Sent |

### Headers

Set headers for a single element with `rz-headers`, as `name: value` pairs or inline JSON. For headers that every request needs, use the app's `headers` option.

```js
const app = rouse({
  headers: { 'X-Client-Version': '2.1' },
});
```

```html
<button data-rz-fetch="click: POST /reports" data-rz-headers="X-Tenant: 42">Run report</button>
```

Headers merge one at a time. Each comes from the first of these that sets it:

1. `app.fetch` `headers`
2. `rz-headers`
3. app `headers`

A `null` value removes a header, including one that Rouse adds.

App `headers` go with every request, cross-origin ones included, so keep secrets out of them if your app calls third-party APIs. `rz-headers` applies only to its own element, not to the elements inside it, and its value is literal text. For a token you read at request time, use a [request interceptor](#interceptors):

```js
app.interceptor('request', (config) => {
  if (new URL(config.url).origin === location.origin) {
    const meta = document.querySelector('meta[name="csrf-token"]');
    config.headers['X-CSRF-Token'] = meta.content;
  }
});
```

Rouse adds these headers to fetches, pushes, and pulls:

| Header | Value | Sent by |
| --- | --- | --- |
| `Rouse-Request` | `true` | Requests to the page's origin |
| `Accept` | `application/json, text/html, image/svg+xml, */*;q=0.8` | Every request |

`Rouse-Request` stays off cross-origin requests, where a custom header forces a CORS preflight that a third-party API may reject. If your own cross-origin server expects it, add it explicitly with `rouse({ headers: { 'Rouse-Request': 'true' } })` or `data-rz-headers="Rouse-Request: true"`.

### Request options

Per-request options, written as `rz-request` pairs in markup or `app.fetch` options in JavaScript.

| `rz-request` key | `app.fetch` option | Effect |
| --- | --- | --- |
| `timeout` | `timeout` | Abort after this long: a duration in markup (`5s`, `300`), ms in JS. Overrides the app `timeout`; an unreadable duration warns and keeps it |
| `abort-key` | `abortKey` | Share an abort key with other requests (see [overlapping requests](#overlapping-requests)) |
| `credentials` | `credentials` | `fetch` `credentials`: `omit`, `same-origin`, `include` |
| `keepalive` | `keepalive` | Let the request outlive the page. A bare key is `true` |
| `redirect` | `redirect` | `fetch` `redirect`: `follow`, `error`, `manual` |
| `cache` | `cache` | `fetch` `cache` mode: `no-store`, `reload`, … |

Any other `rz-request` key warns and is ignored. Headers go in `rz-headers` and the indicator in `rz-indicator`.

### Loading states

While a request is in flight, Rouse adds the `rouse-request` class to the element that sent it, which is enough to style a spinner or dim a button. Two directives change what reacts:

- **`rz-indicator`** puts the class on the elements matching a CSS selector instead. `null` turns it off.
- **`rz-disable`** disables elements until the request finishes. It takes a selector, and an empty value means the element itself. Only buttons, fields, and fieldsets can be disabled.

```css
.spinner { visibility: hidden; }
.spinner.rouse-request { visibility: visible; }
```

```html
<form
  action="/comments"
  method="post"
  data-rz-fetch="submit"
  data-rz-indicator="#saving"
  data-rz-disable="#comment-fields"
>
  <fieldset id="comment-fields">
    <textarea name="body"></textarea>
    <button>Post</button>
  </fieldset>
  <span id="saving" class="spinner">Saving…</span>
</form>
```

Rouse reads the form before disabling anything, so the disabled fields are still sent. When several requests share an indicator, it keeps the class until the last one finishes. An `app.fetch` without a `triggerEl` shows no indicator unless you pass `indicator`.

### Overlapping requests

A fetch from an element has an abort key: the element's own by default, or a shared one from `rz-request="abort-key: search"` (`abortKey` in `app.fetch`). An `app.fetch` without `triggerEl` has none unless you set it. Keys are scoped to the app. Two apps on one page can use the same key without conflict.

What a new request does depends on what is already in flight under its key:

- **A read** (`GET`, `HEAD`, `OPTIONS`, `QUERY`) is aborted, and fires `:abort`.
- **A write** (any other method) is left to finish. The new request is dropped, with no events.

Give elements the same key when their responses compete for one target:

```html
<!-- Switching tabs quickly shows only the last one -->
<button
  data-rz-fetch="click: /tabs/overview"
  data-rz-request="abort-key: tab"
  data-rz-place="innerHTML: #panel"
>Overview</button>
<button
  data-rz-fetch="click: /tabs/activity"
  data-rz-request="abort-key: tab"
  data-rz-place="innerHTML: #panel"
>Activity</button>
```

A newer request never aborts a write, because the server may already have acted on it, and aborting would only discard its response. That covers double submits too: a second click on Save is dropped while the first is in flight. Add `rz-disable` if you also want the button disabled (see [loading states](#loading-states)).

One case isn't silent. A request that switches to a write's abort key after starting still isn't sent; it ends as `CANCELED` and fires `:abort`. That covers a key changed by a `:config` listener or `request` interceptor, and a store pull.

### Sending from JavaScript

`app.fetch` makes the same request from code. Give it a `body` for a method that takes one, or `params` for a query string.

```js
const { data, error } = await app.fetch('/notes', {
  method: 'POST',
  body: { title: 'Groceries' },
});

if (error) {
  console.warn(error.code, error.message);
} else {
  // Without a `triggerEl`, you decide where the data goes
  app.stores.deposit('notes', data);
}

// GET /search?q=rouse&tag=a&tag=b
await app.fetch('/search', {
  params: { q: 'rouse', tag: ['a', 'b'] },
});
```

`app.fetch` never rejects, so a `try`/`catch` won't see a failed request. Check `error` instead, which is `null` on success and set on any failure (see [request errors](#request-errors)). On an HTTP error, `data` still holds the response body.

#### Options for `app.fetch`

`app.fetch` takes every option under [request options](#request-options), any other `RequestInit` field, and these:

| Option | What it does |
| --- | --- |
| `method` | `GET` by default. With a form `triggerEl`, the button's `formmethod` wins over this option, which wins over the form's `method` |
| `body` | Sends a plain object or array as JSON, `URLSearchParams` as urlencoded, and strings, `FormData`, or `Blob` as is. A declared `Content-Type` changes only the header. Replaces the element's data, ignoring `rz-send` with a warning. Fails as `INVALID_REQUEST` on GET or HEAD |
| `params` | Query parameters. An array repeats the key, and each key replaces the value from the URL or the element. `null` and `undefined` add nothing, but still drop the element's value for that key |
| `headers` | Merged over app and element [headers](#headers) |
| `signal` | Cancels the request. Inside a scope, pass `term` to cancel on teardown |
| `triggerEl` | Ties the request to an element, whose data and request directives apply as they would from markup. A disabled or removed element resolves as `CANCELED` |
| `submitter` | With a form `triggerEl`, adds the pressed button's name and value and honors `formaction`, `formmethod`, and `formenctype` |
| `indicator` | An element or selector for the [loading state](#loading-states) |
| `skipInterceptors` | Skips every interceptor |

Without a `triggerEl`, Rouse reads nothing from the DOM, fires events from `app.root`, and routes nothing unless the server sends `Rouse-Place` or `Rouse-Deposit`. Because no element made the request, `Rouse-Place` needs a selector here: a position on its own, such as `delete`, is skipped with a dev warning.

### Changing requests

Request settings aren't wiring, so you can edit them between requests. Rouse reads `rz-send`, `rz-place`, `rz-deposit`, `rz-indicator`, and `rz-disable` (plus `rz-headers` and `rz-request` on a fetch trigger) each time a request is made.

Although `rz-fetch` is read once at bind time, a link's `href` and a form's `action` are read on every request. To change where a request goes, leave the URL out of `rz-fetch` and update the `href` or `action` (with `rz-attr`, for example):

```html
<!--
Each click requests the current href, and the scope's
nextUrl getter advances it.
-->
<section data-rz-scope="pager">
  <a
    href="/results?page=2"
    data-rz-attr="href: nextUrl"
    data-rz-fetch="click"
    data-rz-place="innerHTML: #results"
  >Next</a>
</section>
```

You can also build the URL in a scope. Call `app.fetch` from an `rz-on` handler, and pass the element as `triggerEl` so its `rz-place` still applies:

```js
app.scope('orders', ({ term }) => {
  const state = reactive({ status: 'open' });

  return {
    state,
    load({ el }) {
      app.fetch(`/orders/${state.status}`, { triggerEl: el, signal: term });
    },
  };
});
```

```html
<section data-rz-scope="orders">
  <select data-rz-model="state.status">
    <option value="open">Open</option>
    <option value="shipped">Shipped</option>
  </select>
  <button data-rz-on="click: load" data-rz-place="innerHTML: #orders">Load orders</button>
</section>
<ul id="orders"></ul>
```

## Server responses

Because the server knows its own response best, it gets the last word. Your markup says where returned HTML or JSON should go, but `Rouse-*` response headers can change the destination, fire an event, or redirect the page.

```http
HTTP/1.1 200 OK
Content-Type: text/html
Rouse-Place: beforeend: #log
Rouse-Trigger: entry-added

<li>Saved at 10:42</li>
```

Here, `Rouse-Place` appends the HTML to `#log`, and `Rouse-Trigger` dispatches `entry-added` from the trigger once the HTML is in place (see [triggering events](#triggering-events)).

### Full pages and fragments

Rouse sends the `Rouse-Request: true` header with every same-origin fetch, push, and pull so your server can tell them apart from normal page loads. When your server uses that header to return either a full HTML page or a fragment from one URL, set `Vary: Rouse-Request` on both responses. This is common when you enhance a link or a GET form:

```html
<a href="/posts?page=2" data-rz-fetch="click" data-rz-place="innerHTML: #posts">
  Older
</a>
```

Browsers cache by URL: without `Vary`, pressing Back or revisiting the URL can display the cached fragment as the full page, with no way for Rouse to detect it. If you use `ETag` headers, give the full page and the fragment distinct values as well. Fragments served from their own URLs, like `/posts/list`, need neither precaution.

### Response routing

A response's `Content-Type` decides how Rouse parses the body (`data`), and that decides where it goes. These routes apply to a fetch from markup, and to `app.fetch` with `triggerEl`. Error responses, and an `app.fetch` without `triggerEl`, are routed only if the server sends `Rouse-Place` or `Rouse-Deposit` (see [request errors](#request-errors)).

| `Content-Type` | `data` | Goes to |
| --- | --- | --- |
| `text/*` or XML, including `text/plain` | A string, handled as HTML | The `rz-place` targets. Nowhere without `rz-place` |
| JSON | An object | The `rz-deposit` store, merged as JSON Merge Patch. Nowhere without `rz-deposit` (see [updating from the server](#updating-from-the-server)) |
| JSON | An array | Nowhere. Warns if `rz-deposit` names a store |
| JSON | A string, number, or boolean | Nowhere. Warns if the element or the server names a destination |
| Anything else, or none | A `Blob` | Nowhere, without a warning |

A `204` or `205` has no body to route, and an empty body that isn't text or HTML reads as `null`. Because `text/plain` is placed as markup, escape any user input that a plain-text response echoes. Code can also take a response itself, from the `app.fetch` result or `rz:fetch:success`, and merge JSON into a store with `app.stores.deposit(name, data)`.

Routing isn't an event. Placement and deposit run right after `:success` or `:error`, and stopping an event's propagation can't block them. To block one, cancel `rz:dom:place:before` or `rz:store:patch:before` (see [lifecycle events](#all-lifecycle-events)). A `rz:dom:place:before` listener can also rewrite the HTML.

### Placing HTML

`rz-place` controls where the HTML from a successful response goes. Without it, that HTML is silently left unplaced unless the server sends `Rouse-Place` (see [response headers](#response-headers)). To use it, write a position and then a selector for the target, or leave off the selector to place the HTML relative to the element itself:

```html
<!-- Replaces the content of #results -->
<input
  name="q"
  data-rz-fetch="input|debounce-[400ms]: /search"
  data-rz-place="innerHTML: #results"
>

<!-- Replaces the button itself -->
<button
  data-rz-fetch="click: POST /follow"
  data-rz-place="outerHTML"
>Follow</button>
```

Available position options:

| Position | Effect |
| --- | --- |
| `innerHTML` | Replaces the target's content |
| `outerHTML` | Replaces the target itself |
| `beforebegin` | Inserts before the target |
| `afterbegin` | Inserts inside the target, before its first child |
| `beforeend` | Inserts inside the target, after its last child |
| `afterend` | Inserts after the target |
| `delete` | Removes the target and ignores the HTML |

Positions aren't case-sensitive, and selectors apply to every match inside `app.root` (so one response can update every copy of a notification badge, for example). Multiple placements are separated with a comma and a space, and each one receives the same HTML. To apply one position to multiple selectors, quote the list:

```html
<!-- Appends to #log and replaces the content of #latest -->
<button
  data-rz-fetch="click: /entry"
  data-rz-place="beforeend: #log, innerHTML: #latest"
>Add</button>

<!-- Appends to both -->
<button
  data-rz-fetch="click: /notice"
  data-rz-place="beforeend: '#log, #history'"
>Notify</button>
```

Directives in placed HTML bind like any others. An empty value, an entry that doesn't start with a position, or a selector that matches nothing warns in the development build, and any other placements still run.

#### Empty responses

An empty HTML body is placed like any other, which lets a search with no results empty its list with `innerHTML`. A delete often has nothing to send back either, and how your server answers decides what happens to the page:

```html
<li id="item-7">
  Milk
  <button
    data-rz-fetch="click: DELETE /items/7"
    data-rz-place="outerHTML: #item-7"
  >Delete</button>
</li>
```

| The server answers with | Result |
| --- | --- |
| `200` and an empty HTML body | The item is removed |
| `204` or `205` | Nothing changes, because `rz-place` doesn't run, not even for `delete` |
| `204` and `Rouse-Place: delete: #item-7` | The item is removed, because `Rouse-Place` still runs |

### Response headers

Rouse acts on `Rouse-*` response headers only from a same-origin response, judged by the final URL after redirects: the origin it sends `Rouse-Request` to. It ignores them on a cross-origin response and logs a dev warning.

| Header | Effect | Applies to |
| --- | --- | --- |
| `Rouse-Place` | Replaces `rz-place` for this HTML response, same grammar (`beforeend: #log`, `delete`). Works without `rz-place` too | fetch |
| `Rouse-Deposit` | Replaces `rz-deposit` for this JSON response (`@results`) | fetch |
| `Rouse-Trigger` | Dispatches one event after `:success` (see [triggering events](#triggering-events)). A comma list isn't split. `detail` is the response | fetch, push, pull |
| `Rouse-Redirect` | Navigates the page to the URL after `:end`, once every lifecycle listener has run, on success and error responses alike. The response doesn't route. `http(s)` URLs only, any origin | fetch |
| `Rouse-Replace-Url` | `history.replaceState` to the URL; same origin only. For a history entry, send `Rouse-Redirect` | fetch |

Every header applies to error responses too (with the exception of `Rouse-Trigger`, which fires only on success). Say a form appends each new entry to a list with `rz-place`. When the server rejects one, it can send the message somewhere else:

```http
HTTP/1.1 422 Unprocessable Content
Content-Type: text/html
Rouse-Place: innerHTML: #entry-error

<p>That title is already taken.</p>
```

#### Triggering events

A response has only one body, so it can't carry different fragments for different targets, or HTML and store data together. If another part of the page needs to react, send `Rouse-Trigger` with an event name. Here, the server answers a new entry with its `<li>` and `Rouse-Trigger: entry-added`:

```html
<!-- An ancestor of the form hears the event as it bubbles -->
<section data-rz-scope="entries" data-rz-on="entry-added: refresh">
  <form
    action="/entries"
    method="post"
    data-rz-fetch="submit"
    data-rz-place="beforeend: #log"
  >
    <input name="title">
  </form>
  <ul id="log"></ul>
</section>

<!-- Elsewhere on the page, listen with the root modifier -->
<span
  data-rz-fetch="entry-added|root: /entries/count"
  data-rz-place="innerHTML"
>12</span>
```

The event fires after the response is placed or deposited, just before `:end`. A listener already sees the new entry in `#log`, and elements in the placed HTML are bound and can hear the event too, with the `root` modifier. It still fires if a `:before` listener cancels the placement or patch. If the response replaced or removed the trigger, the event fires from its nearest remaining ancestor. A listener on a list still hears a row that deleted itself.

#### Redirects

To send the user to another page, return `Rouse-Redirect` with a non-`3xx` status code (such as `204` or `200`) so the browser doesn't follow it as a native redirect:

```http
HTTP/1.1 204 No Content
Rouse-Redirect: /entries/42
```

A redirect the browser follows (`3xx`) routes its final response like any other, regardless of origin. If that's a full page, it lands in the `rz-place` target, or nowhere without one. Rouse never sees the `3xx` itself, so a server using Post/Redirect/Get has to set `Rouse-*` headers on the response the redirect lands on. To refuse redirects, set `data-rz-request="redirect: error"`, which fails the request with `NETWORK_ERROR`. For a redirect to a login page, see [expired sessions](#expired-sessions).

## Request errors

By default, a failed request shows the user nothing. Error responses skip `rz-place` and `rz-deposit`, so a `4xx` or `5xx` body reaches the page only if the server routes it with a header or your code renders it.

A failure is also a result rather than an exception. `app.fetch` resolves with `error` set instead of rejecting:

```js
// No try/catch needed: a failed request still resolves
const { data, error } = await app.fetch('/entries/42');

if (error) {
  console.log(error.code); // 404, or a string such as 'NETWORK_ERROR'
} else {
  console.log(data);
}
```

A failed request also fires `rz:fetch:error` (`rz:push:error` or `rz:pull:error` for sync). Cancellations fire `:abort` instead, and some requests are dropped with no events (see [error codes](#error-codes)). `rz-sse` streams report failures differently (see [reconnecting and failures](#reconnecting-and-failures)).

### Handling strategies

Choose based on where you want to handle the failure. Strategies can be combined: a server-routed form error and an app-wide toast can handle the same response.

| Strategy | Mechanism | Fits |
| --- | --- | --- |
| Server-routed | `Rouse-Place` or `Rouse-Deposit` on a fetch's error response | Server-rendered error HTML, field validation; no client code |
| Store status | `@name::status.error` in markup | A failed push or pull, with no client code. Holds `code` and `message` only, and an HTTP error's `message` is the status text. Requires the sync plugin |
| Trigger-local | `data-rz-on="rz:fetch:error: showError"` on the trigger or an ancestor. For sync, `rz:push:error` or `rz:pull:error` | One form or widget. An ancestor hears every failure inside it |
| App-wide | `app.on('rz:fetch:error', fn)`, or the push and pull events | Toasts and logging |
| Interceptor | `app.interceptor('error', fn)` | Normalize, rewrite, or [retry](#retries) every failed fetch, push, and pull. Runs before any error event |
| Inline | `const { error } = await app.fetch(…)`. For sync, check `app.stores.status(name).error` after awaiting | Code that makes the request |

A server-routed strategy needs a response to work with. A `TIMEOUT` or `NETWORK_ERROR` has none, so handle those in code. Requests also have no timeout until you set one, for the whole app (see [config options](#config-options)) or per request (see [request options](#request-options)).

### Errors from the server

The server can show its own errors with no client code by sending `Rouse-Place` or `Rouse-Deposit` on the error response. For a form, the simplest approach is to render it again with the messages inside:

```html
<form action="/signup" method="post" data-rz-fetch="submit" data-rz-place="outerHTML">
  <input name="email">
  <button>Sign up</button>
</form>
```

```http
HTTP/1.1 422 Unprocessable Content
Content-Type: text/html
Rouse-Place: outerHTML

<form action="/signup" method="post" data-rz-fetch="submit" data-rz-place="outerHTML">
  <input name="email" value="ada@">
  <p role="alert">Enter a valid email address.</p>
  <button>Sign up</button>
</form>
```

`Rouse-Place: outerHTML` replaces the form with the one in the body, so fill the submitted values back in. On success, `rz-place` replaces the form with whatever the server sends, and any old message goes with it. To send the user to another page on success, respond with `Rouse-Redirect` rather than a `303`, which would put that whole page where the form was (see [redirects](#redirects)).

When the form should stay in place, send the messages as JSON into a store instead:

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

The body merges into the store: a field it leaves out keeps its old message. Send every field on each response, with `""` for the valid ones. Send `Rouse-Deposit` on the success response too. That response has to be JSON as well, or Rouse ignores the header.

### Handling errors in code

Use code when the request gets no response, or when you want to do more than show what the server sent. For one part of the page, handle the error event with `rz-on` on the trigger or an ancestor, and clear the message when the next request starts:

```html
<div data-rz-scope="importer">
  <button
    data-rz-fetch="click: POST /import"
    data-rz-on="rz:fetch:start: clear, rz:fetch:error: showError"
  >Import</button>
  <p role="alert" data-rz-text="state.error"></p>
</div>
```

```js
app.scope('importer', () => {
  const state = reactive({ error: '' });

  return {
    state,
    clear() {
      state.error = '';
    },
    showError({ e }) {
      const { code } = e.detail.error;
      state.error =
        code === 'TIMEOUT' || code === 'NETWORK_ERROR'
          ? "Couldn't reach the server. Try again."
          : 'The import failed.';
    },
  };
});
```

To handle failures for the whole app, listen with `app.on`. A fetch's event carries the response itself, while a push or pull's carries `{ storeName, result }`.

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
```

Code that awaits `push()` or `pull()` gets nothing back, so read the store's status:

```js
await app.stores.push('cart');
const pushError = app.stores.status('cart').error;
```

A `CANCELED` result isn't really a failure, and error events and `error` interceptors never see it. `app.fetch` still resolves with it because there's no data to use. Check for it before reporting an error from the result, or every search that a newer one replaces will report a failure.

### Expired sessions

When a session expires, answer Rouse requests (`Rouse-Request: true`) with a `401` instead of your usual redirect to the login page. The browser follows a redirect on its own, so Rouse only sees the page that comes back:

- A fetch places it in the `rz-place` target, or does nothing without one.
- A push or pull can treat it as success. A pushed store then reads clean even though the server saved nothing.

Add `Rouse-Redirect: /login` to the `401` to send a fetch's user to the login page. A push or pull ignores that header, so send the user there from code. One error interceptor covers fetches and sync alike:

```js
app.interceptor('error', (error) => {
  if (error.code === 401) {
    location.assign('/login');
  }
  return error;
});
```

### Error codes

`error` is `null` on success, else `{ code, message, body?, parseError?, original? }`. `code` identifies the failure.

| `code` | What it means |
| --- | --- |
| HTTP status (number) | Non-2xx response. `body` is the parsed error body; `parseError` is set if it didn't parse |
| `TIMEOUT` | The `timeout` elapsed |
| `CANCELED` | Aborted by a newer request, a signal, or `app.destroy()`, which fires `:abort` instead of `:error`. A request fires no events when `:config` prevents it, its trigger is [disabled](#order-and-guarantees) or removed, or a write in flight holds its abort key |
| `NETWORK_ERROR` | No response, the body failed to download, or a `request` interceptor threw; `original` is the thrown error |
| `PARSE_ERROR` | A 2xx body that couldn't be parsed: malformed JSON, or an event stream (open it with `rz-sse`) |
| `INVALID_REQUEST` | Can't be sent as written: a body on GET or HEAD, a URL that's missing or doesn't resolve, or a body or header that can't be serialized. A bad URL in markup, a store's endpoint, or the call itself fires no events |
| `INTERNAL_ERROR` | A `response` or `error` interceptor threw, or Rouse threw unexpectedly |

## Interceptors

Interceptors let you apply cross-cutting policies—like auth, tracing, or unwrapping API envelopes—in one place. They run on every fetch, push, and pull the app makes (though not on `rz-sse` streams). Within each phase, interceptors can be async and run in registration order, passing each result to the next. Register them before `app.start()` so no request goes out without them (see [create and start an app](#create-and-start-an-app)).

### Interceptor phases

Register an interceptor with `app.interceptor(phase, fn)`. Each phase receives different values and treats what you return differently:

| Phase | Function | Runs | Return |
| --- | --- | --- | --- |
| `request` | `(config) => config \| void` | After `:start`, before sending | Optional. An object is merged into the config one level deep, so returned `headers` replace them all |
| `response` | `(data, response, config) => data` | On a 2xx response, before routing | Required. Replaces `data`; returning nothing sets it to `undefined` |
| `error` | `(error, config, { resend, signal }) => error \| void` | On any failure, including HTTP errors and timeouts | Optional. An object replaces `error`, and anything else keeps it. The response from `resend()` ends the request with that response (see [retries](#retries)) |

### Editing the request

A `request` interceptor runs just before each request is sent, which makes it the place for headers and tokens. Edit `config` in place:

```js
app.interceptor('request', async (config) => {
  // Only your own server gets the token
  if (new URL(config.url).origin === location.origin) {
    config.headers.Authorization = `Bearer ${await getToken()}`;
  }
});
```

Interceptors also run for requests to other origins. Check `config.url` before adding a credential, as this example does, or your token gets sent to every server the app calls.

`config` is the object that's sent: the same one a `:config` [event listener](#all-lifecycle-events) edits and `response.config` carries, with an absolute `url`. A query string written into the URL stays in `config.url`, but the values Rouse adds, including an element's data on a `GET`, are in `config.params`. A logger or request signer needs both.

Some of the request is settled before a `request` interceptor runs:

- **The body** is already built: a plain object for JSON, `URLSearchParams`, or `FormData`. Changing `Content-Type` doesn't convert it. A push's body is a JSON string, and editing it sends data that Rouse never records as saved.
- **Indicators and `rz-disable`** are resolved first, so changing `indicator` has no effect. Change it in `:config`. Changing `triggerEl` won't move them either, but it does change where the response goes, since Rouse reads `rz-place` and `rz-deposit` from that element once the response arrives.

Unlike an interceptor, a `:config` listener runs synchronously. It can be limited to a subtree, cancel the request with `preventDefault()`, read `storeName` on a push or pull, and edit fields before indicators apply. Reach for `:config` when you need those capabilities, and use an interceptor for app-wide or async policies.

### Response data

A `response` interceptor reshapes `data` before anything uses it. It must return a value, including for bodies it leaves alone:

```js
// The API wraps JSON bodies as { result, meta }
app.interceptor('response', (data) => {
  if (data && typeof data === 'object' && 'result' in data) {
    return data.result;
  }
  return data; // HTML, null, and other bodies pass through
});
```

The `data` it receives is whatever the response parsed to, which includes HTML strings and `null`. Because the body has already been read, work from `data`—calling `response.json()` or `response.text()` throws. Use `response` for its status and headers.

Don't sanitize HTML there: stream messages and `app.place()` content never reach it. Use `rz:dom:place:before` instead, one of the [lifecycle events](#all-lifecycle-events).

### Errors and cancellation

An `error` interceptor sees a failure before your code does. Edit the error in place, or return a new one:

```js
// Failures with no response get a message you can show
app.interceptor('error', (error) => {
  if (error.code === 'TIMEOUT' || error.code === 'NETWORK_ERROR') {
    error.message = "Couldn't reach the server. Try again.";
  }
});
```

Error events, `app.fetch` callers, and `@name::status.error` all get the new message.

A throw in a `request` interceptor fails the request as `NETWORK_ERROR`, with the thrown error as `original`, and runs the `error` phase, which can [retry](#retries) it. A throw in a `response` or `error` interceptor fails the request as `INTERNAL_ERROR` without running the `error` phase.

A canceled request skips the `response` and `error` phases. To close what a `request` interceptor opened, such as a timer or trace span, listen for `rz:fetch:end` (`rz:push:end` and `rz:pull:end` for sync).

### Lifetime and opting out

`app.interceptor` returns a teardown and takes `{ signal }`. In a scope, pass `signal: term` to remove it with the scope. It still applies to every request in the app, not just the scope's, and each instance of the scope adds its own, so two instances run it twice.

`skipInterceptors: true` skips every phase. Pass it to `app.fetch`, `push()`, or `pull()` for one call, or set it in a store's options to cover all of that store's pushes and pulls. Markup can't opt out.

### Retries

Rouse never retries a failed request, since only the app knows which requests are safe to send twice. An `error` interceptor retries with the app's policy: `resend()` sends the request again with the same config, and returning its response ends the request with that response. Later `error` interceptors are skipped, since the resent request ran the whole chain. If `resend()` succeeds and the interceptor returns something else, the request stays failed and Rouse logs a dev warning.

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

A failed resend runs every `error` interceptor again, including this one, which is why the example caps its attempts with a count for each `config`. Request interceptors run again too, on the same `config`. Setting a field there is safe, but appending to one, such as adding to `config.url`, happens once per attempt.

#### What the rest of the app sees

A retried request is still one request to most of the app:

- **Once per request:** `:config`, `:start`, one outcome event (`:success`, `:error`, or `:abort`), `:end`, indicators, `rz-disable`, and a push or pull's `@name::status.syncing`
- **On every attempt:** request interceptors, the network request, and `response` or `error` interceptors

What another `error` interceptor sees depends on where you register it. One registered before the retry sees every attempt's failure, and one registered after sees only the final failure. For sync, `rz:push:error` fires only if the last attempt fails, and edits made during a push's retries go out in one follow-up push.

#### Canceling a retry

The `signal` your interceptor receives aborts when the request is canceled: by the `signal` option, by `app.destroy()`, or, for a read, by a newer request with the same `abortKey`, such as a newer pull. `timeout` never aborts it, since it applies to each attempt on its own. Pass it to anything that waits, as `sleep` does. Once it aborts, `resend()` sends nothing and returns `CANCELED`. Returning that fires `:abort` and skips any interceptors registered after the retry.

A write is different. It keeps its `abortKey` through its retries, and the newer request is dropped instead.

#### Refreshing a token

An expired access token is another common reason to resend. A `401` means the server turned the request away, which makes it safe to send again even for a `POST`. Refresh the token, then call `resend()`. The request interceptors run again and pick up the new one:

```js
const refreshed = new WeakSet();

app.interceptor('error', async (error, config, { resend }) => {
  if (error.code !== 401 || refreshed.has(config)) {
    return error;
  }
  refreshed.add(config);
  return (await refreshToken()) ? resend() : error;
});
```

Here `refreshToken` returns `true` on success. Have it use plain `fetch` or `skipInterceptors: true`, or a `401` from the refresh itself would start another refresh. Requests that fail together each call it, so share one promise while a refresh is running.

If you also redirect to a login page (see [expired sessions](#expired-sessions)), register this interceptor first. A resend that succeeds never reaches the redirect, while a failed refresh or resend still does.

## Server-sent events

Server-sent events let the server send updates without being asked, and a live feed uses the same `rz-place`, `rz-deposit`, and triggers as everything else. `rz-sse` opens an `EventSource`. Requires the [sse plugin](#the-sse-plugin).

```html
<!--
Unnamed messages append to #log, "stale" pulls @feed, and "done" closes the stream
-->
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

A blank line ends each message, and `event:` names it. Each line of a multi-line HTML fragment needs its own `data:` prefix. A named message needs a `data:` line even when it carries nothing, or the browser drops it. The response needs `Content-Type: text/event-stream`, and the server keeps it open to send more.

### Messages

#### Unnamed messages

An unnamed message is a payload, routed like a fetch response. A JSON object goes to the element's `rz-deposit` store (JSON arrays won't go anywhere since stores only merge objects). Anything else is HTML, which goes where `rz-place` says and nowhere without it. JSON that doesn't parse is treated as HTML, which means it lands on the page if the element has `rz-place`.

```html
<!-- HTML is appended to the list, and JSON updates the @stats store -->
<ul
  data-rz-sse="ready: /builds"
  data-rz-place="beforeend"
  data-rz-deposit="@stats"
></ul>
```

```event-stream
data: <li>Build 41 passed</li>

data: {"passed": 41, "failed": 2}
```

An empty `data:` line is still a message. It's placed like any other, which clears an `innerHTML` target. To keep a connection alive, send a comment line with a colon prefix (e.g., `: ping`) instead, which the browser ignores.

#### Named messages

A named message is never placed or deposited. It fires `sse-[name]` triggers, which work on any directive that takes a trigger, such as `rz-on`, `rz-fetch`, `rz-pull`, or `rz-close`. A trigger hears a stream opened on its own element or on one of its descendants. That leaves out a trigger on a child of the stream's element, which needs `|root` to hear it (same as any trigger that should hear every stream in the app). An `rz-on` method reads the message from `e.detail.data`. It's parsed if it's a JSON object or array, and the raw string otherwise.

```html
<!-- A "cart-updated" message with data {"count": 3} calls update -->
<section
  data-rz-scope="cart"
  data-rz-sse="ready: /events"
  data-rz-on="sse-[cart-updated]: update"
>
  <p data-rz-text="state.count"></p>
</section>
```

```js
app.scope('cart', () => {
  const state = reactive({ count: 0 });

  return {
    state,
    update({ e }) {
      state.count = e.detail.data.count;
    },
  };
});
```

#### Listening from JavaScript

From JavaScript, `rz:sse:message` carries `event` (`'message'` when unnamed) and `data`. The browser only delivers a name that something has subscribed to, though, so a listener on its own gets unnamed messages alone. An `sse-[name]` trigger subscribes the name, and so does `app.on`:

```js
app.sse('/events');

app.on({ sse: 'cart-updated' }, (e) => refreshCart(e.detail.data));
```

### Opening and closing

Any trigger opens the stream, such as `ready` or `click`. An element carries one stream, and a trigger on a live one does nothing. To close it, give `rz-close` one or more triggers separated by spaces, any of which closes it (multiple triggers separated by commas are rejected with a warning).

```html
<!-- Opens on click, and closes on a "done" message or the Escape key -->
<button
  data-rz-sse="click: /builds/42/log"
  data-rz-close="sse-[done] keydown|window.key-[escape]"
  data-rz-place="beforeend: #build-log"
>
  Watch build
</button>
<ul id="build-log"></ul>
```

After a stream is closed by `rz-close`, a prevented `rz:sse:error`, or a rejected connection, the element's next open trigger opens a new one. So does another `rz-sse` element or an `app.sse` call for that URL.

You can also open a stream from JavaScript with `app.sse(url, options?)`. `rz-close` doesn't apply to it, so close it with the function the call returns, or by aborting a `signal` you pass in. For its messages, either listen in code (see [listening from JavaScript](#listening-from-javascript)) or pass an element as `triggerEl`, which routes unnamed ones by that element's `rz-place` and `rz-deposit`:

```js
// <ul id="feed" data-rz-place="beforeend"></ul>
const close = app.sse('/builds', {
  triggerEl: document.querySelector('#feed'),
});
```

#### Shared connections

Elements and `app.sse` calls on the same URL, with the same `withCredentials` setting, share one connection. Each holds it separately, and the connection ends with the last hold. An element releases its own when `rz-close` fires or the element is removed. An `app.sse` call releases when you call its close function or its `signal` aborts, but not when its `triggerEl` is removed. `app.destroy()` releases them all. Every message arrives once per holder. Two elements on one URL with the same `rz-place` target place an unnamed message twice, and a `|root` trigger runs twice for a named one.

### Reconnecting and failures

The browser reconnects after a dropped connection, and resends `Last-Event-ID` if your messages carried `id:` lines. A `retry:` line in the stream sets how long it waits, in milliseconds, and Rouse has no option of its own for that.

```event-stream
: Wait 10 seconds before reconnecting
retry: 10000

id: 41
data: <li>Build 41 passed</li>

id: 42
data: <li>Build 42 failed</li>
```

If the connection drops after the second message, the browser's next request carries `Last-Event-ID: 42`, which tells your server where to pick up.

The browser also reconnects when the server ends the response on purpose, which is why a finite stream needs a final message for `rz-close` to hear, like `done` in the first example.

Each lost or rejected connection fires `rz:sse:error`. Calling `preventDefault()` on it closes the stream for every holder, and `rz:sse:close` reports `'canceled'`. A non-200 response or a wrong `Content-Type` is never retried, and reports `'failed'`. To end a stream for good from the server, answer the next attempt with a `204`.

To show users the state of the connection, handle `rz:sse:open`, `rz:sse:error`, and `rz:sse:close`. Put `rz-on` on the element with `rz-sse`, since a child doesn't hear these events:

```html
<section
  data-rz-scope="feed"
  data-rz-sse="ready: /events"
  data-rz-on="rz:sse:open: connected, rz:sse:error: dropped, rz:sse:close: closed"
  data-rz-place="beforeend: #log"
>
  <p data-rz-text="state.status"></p>
  <ul id="log"></ul>
</section>
```

```js
app.scope('feed', () => {
  const state = reactive({ status: 'Connecting…' });

  return {
    state,
    connected() {
      state.status = 'Live';
    },
    dropped({ e }) {
      state.status = 'Reconnecting…';
      // Give up after five failed attempts
      if (e.detail.attempt >= 5) {
        e.preventDefault();
      }
    },
    closed({ e }) {
      const { reason } = e.detail;
      if (reason === 'failed' || reason === 'canceled') {
        state.status = 'Disconnected';
      }
    },
  };
});
```

`EventSource` doesn't report a status code, which means the stream itself can't tell you that a session expired. If your streams require sign-in, send an ordinary request when one fails, and your usual handling for [expired sessions](#expired-sessions) takes over:

```js
app.on('rz:sse:close', (e) => {
  if (e.detail.reason === 'failed') {
    app.fetch('/session'); // any route that returns 401 when signed out
  }
});
```

### Headers and cookies

A stream isn't a Rouse request, and `EventSource` can't send custom headers, so `rz-headers`, `rz-request`, interceptors, `rz-indicator`, and the `Rouse-*` response headers don't apply. Same-origin streams send cookies as usual. To send them cross-origin, pass `withCredentials: true` to `app.sse`. For an `rz-sse` element, set it in an `rz:sse:config` listener, registered before `app.start()`:

```js
app.on('rz:sse:config', (e) => {
  const { config } = e.detail;
  if (config.url.startsWith('https://feeds.example.com/')) {
    config.withCredentials = true;
  }
});
```

The other server also has to allow credentials: `Access-Control-Allow-Credentials: true`, with your origin named in `Access-Control-Allow-Origin`.

## Multiple apps

Most pages need only one app. Creating a second app gives part of the page its own stores, scopes, interceptors, listeners, plugins, and config, letting you update or tear down that region without disturbing the rest. This pays off in cases like these:

- **Independently owned code:** A widget or section maintained by another team can name its stores and scopes freely without colliding with the rest of the page.
- **Dynamic regions:** A region that mounts and unmounts can be cleaned up with a single `destroy()` call, ending its listeners, streams, and in-flight requests while the rest of the page keeps running.
- **Separate backends:** A region talking to a different API can configure its own `baseUrl`, headers, and interceptors so its auth tokens never leak onto another app's requests.
- **Isolated tests:** Each test can spin up a fresh app and `destroy()` it afterward, leaving no stores or listeners behind for the next run.

### Creating a second app

Apps sit side by side. Since the default `root` is the entire document, give every app its own `root`:

```js
const main = rouse({ root: '#main' });
const sidebar = rouse({ root: '#sidebar', baseUrl: '/sidebar-api' });

main.store('cart', { items: [] });
sidebar.store('cart', { items: [] }); // Separate from the main app's @cart

main.start();
sidebar.start();
```

Registration is also per app. When multiple apps need the same scopes or interceptors, you can extract a shared factory function:

```js
function createApp(root) {
  const app = rouse({ root });
  app.scope('counter', counter);
  app.interceptor('request', addAuth);
  return app;
}

createApp('#main').start();
createApp('#sidebar').start();
```

### Overlapping roots

An app root cannot be nested inside another app's root or contain one:

```js
const main = rouse({ root: '#main' });

rouse({ root: '#main .widget' }); // Throws: inside the main app
rouse(); // Throws: the document contains the main app
```

An app claims its root from creation until `destroy()`—even before `start()` is called—and `start()` re-checks the boundary in case the element moved in the DOM. Rouse only sees a move after it happens, so moving or inserting another app's root into a running app can't throw. Rouse logs an error instead. The running app leaves the added element unbound, and nothing about the moved app is guaranteed.

Rouse marks claimed roots with a `data-rouse-app` attribute (and removes it on `destroy()`). If you save HTML that includes a live root, such as from `outerHTML`, strip `data-rouse-app` before you reuse it.

### What apps still share

Separate apps still share the page, so a few things cross between them:

- **Document and window events:** Triggers with the `document` or `window` modifiers hear events from every app, including Rouse's own [lifecycle events](#lifecycle-events). To listen only to your own app's events, use the `root` modifier—or `app.on`, which listens on the app root by default.
- **Web Storage:** Two persisted stores with the same `persistKey` in the same storage overwrite each other's saved data, even across apps. The development build logs a warning when this happens.
- **SSE streams:** Streams pointing to the same URL with the same `withCredentials` setting share a single underlying connection.

### Communicating between apps

#### Via DOM events

Because app roots do not overlap, an event dispatched inside one app never bubbles through another app's root—but any bubbling event still reaches `document`. To notify another app, dispatch an event as usual and listen for it on `document`:

```js
// In a scope of the main app
dispatch(host, 'item-added', { quantity: 1 });

// In the sidebar app
sidebar.on(document, 'item-added', (e) => addItems(e.detail.quantity));
```

In markup, use the `document` modifier: `data-rz-on="item-added|document: add"`.

#### Via shared reactive state

To share live state across apps instead, pass the same `reactive()` object to `app.store()` in each app. Writing to the state in either app updates bindings in both:

```js
const cart = reactive({ items: [] });

main.store('cart', cart);
sidebar.store('cart', cart);
```

## Programmatic API

Markup covers the common cases, and JavaScript picks up the rest. The app that `rouse()` returns sends requests, listens for events, places HTML, and opens streams from code, and the package exports the reactivity helpers that scopes are built from.

```js
// Request through the app's config and interceptors; never rejects
const { data, error } = await app.fetch('/api/user', { timeout: 5000 });

// Listen the way a markup trigger does: keyup|ctrl.key-[arrowup]
app.on('keyup', bump, { ctrl: true, key: 'ArrowUp' });

// Insert HTML the way rz-place would
app.place('#log', 'beforeend', '<li>Done</li>');

// With the sse plugin: open a stream that places messages by feed's rz-place
const close = app.sse('/events', { triggerEl: feed });
```

### App members

Methods and properties on the app that `rouse()` returns.

| Member | Returns | Notes |
| --- | --- | --- |
| `app.scope(name, setup)` | The app | Registers a scope, so calls chain. Register before the markup that names it is scanned. Reusing a name replaces the setup, with a dev warning (see [scopes](#scopes)) |
| `app.store(name, data, config?)` | The store | Creates an app-wide store. Throws if the name is taken, `data` isn't a plain object, or `config` is invalid (see [stores](#stores)) |
| `app.start()` | | Scans the root, sets up its scopes, and binds its directives before returning. Throws if the root now overlaps another app's (see [multiple apps](#multiple-apps)). Calling it again, or after `destroy()`, warns and does nothing |
| `app.destroy()` | | Unbinds everything, ends every listener, stream, and request, and releases the root. It's final, and also works on an app that never started. `rz:app:destroy` fires only if the app started |
| `app.fetch(url, options?)` | A promise of `{ data, error, status, headers, response, config }` | Sends a request through the app's config and interceptors, and never rejects (see [options for app.fetch](#options-for-app-fetch)) |
| `app.on([target,] event, callback, options?)` | A teardown function | Listens until the app is destroyed or `options.signal` aborts (see [listening from JavaScript](#listening-from-javascript)) |
| `app.place(target, position, html)` | `true` if anything was placed | Inserts HTML the way `rz-place` does, without sanitizing it. `target` is an element, or a selector that matches every element within the app root. `position` is `innerHTML`, `outerHTML`, `beforebegin`, `afterbegin`, `beforeend`, `afterend`, or `delete`. Case doesn't matter, here or in `rz-place` and `Rouse-Place`. An unknown position warns and places nothing |
| `app.sse(url, options?)` | A close function | Opens a stream, or joins one already open at that URL. Requires the sse plugin. Options: `triggerEl`, `withCredentials`, `signal`. Without `triggerEl`, nothing is placed or deposited; listen for `rz:sse:message`. Call the close function, abort `signal`, or destroy the app to end it, since removing `triggerEl` doesn't |
| `app.interceptor(phase, fn, options?)` | A teardown function | Adds an interceptor for the `'request'`, `'response'`, or `'error'` phase (see [interceptors](#interceptors)) |
| `app.stores` | The store manager | Reads, syncs, and manages stores by name (see [store manager methods](#store-manager-methods)) |
| `app.root` | The root element | Resolved from `config.root` at creation. Every event bubbles to it, and `app.on` listens on it by default |
| `app.config` | The resolved config | Read-only. Per-request options go in `rz-request`, `app.fetch` options, or a `request` interceptor |
| `app.isReady` | A boolean | `true` once `rz:app:ready` has fired, on the frame after the first scan. From then on, a new `ready` trigger fires on the next microtask |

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

The callback receives the event, and can also be an object with a `handleEvent` method, as with `addEventListener`. A trigger source that fires without an event, such as `interval` or `edit`, passes a `CustomEvent` whose `target` is `null`. The callback never runs before `app.on` returns, even if the app is already ready or the media query already matches.

### Package exports

Named exports from `rousejs`. The plugins ship separately, as `sync` from `rousejs/sync` and `sse` from `rousejs/sse`.

| Export | Returns | Notes |
| --- | --- | --- |
| `rouse(config?)` | An app (`RouseApp`) | Also the default export. Throws if the root already has an app, is inside another app's root, or contains one (see [multiple apps](#multiple-apps)). `new RouseApp(config)` does the same |
| `reactive(obj, options?)` | A deep proxy of a plain object or array | See [reactive proxies](#reactive-proxies) |
| `signal(val)` | A signal: `s()` reads, `s(v)` writes | See [signals](#signals) |
| `computed(fn)` | A cached derived value, read as `c()` | See [computeds](#computeds) |
| `effect(fn)`, `effect(compute, apply, options?)` | A stop function | See [effects](#effects) |
| `batch(fn)` | `fn`'s result | See [batching](#batching) |
| `selection(options?)` | A selection (`Selection`) | See [selected items](#selected-items) |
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

Every `rz:*` event, when it fires, and its `detail`. The `rz:push:*` and `rz:pull:*` events need the [sync plugin](#the-sync-plugin), and the `rz:sse:*` events need the [sse plugin](#the-sse-plugin).

| Event | When | Detail |
| --- | --- | --- |
| `rz:app:start` | `start()` begins, before the scan | `{ app }` |
| `rz:app:ready` | The frame after the first scan | `{ app }` |
| `rz:app:destroy` | `destroy()`, if the app started | `{ app }` |
| `rz:scope:connect` | After `connect()`, once everything in the scan is attached. Not fired when setup throws | `{ instance, host }` |
| `rz:scope:disconnect` | Bindings detached; fires once for each `connect`. `instance` is for recognizing the scope, not calling it | `{ instance, host }` |
| `rz:fetch:config`<br>`rz:push:config`<br>`rz:pull:config` | Before sending. **Cancelable**: prevented, nothing else fires. Edit `config` in place (absolute `url`, `method`, `headers`); it's the object sent | `{ config }`; push/pull add `storeName` |
| `rz:fetch:start`<br>`rz:push:start`<br>`rz:pull:start` | Indicators applied. Request interceptors run and the request is sent next | as `:config` |
| `rz:fetch:success`<br>`rz:push:success`<br>`rz:pull:success` | A 2xx response that parsed and passed the `response` interceptors. Exactly one of `:success`, `:error`, `:abort` fires | Fetch: the response `{ data, error, status, headers, response, config }`. Push/pull: `{ storeName, result }` |
| `rz:fetch:error`<br>`rz:push:error`<br>`rz:pull:error` | Any other failure, including an error status, network failure, timeout, unparseable body, or throwing interceptor (see [error codes](#error-codes)) | as `:success` |
| `rz:fetch:abort`<br>`rz:push:abort`<br>`rz:pull:abort` | Canceled by a newer request, a `signal`, `app.destroy()`, or a write that holds its `abortKey` ([overlapping requests](#overlapping-requests)) | as `:config` |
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
| `ScopeCtx<E>` | The setup's argument (see [setup context](#setup-context)) |
| `HandlerCtx<E>` | A handler's argument (see [handler context](#handler-context)) |
| `RenderHandlerCtx<Item, E>` | `HandlerCtx` narrowed for a handler bound only inside `rz-render`: `render.item` is `Item`, `render.index` is never `null`. Same object at runtime |
| `BindableValue` | What a binding can write |
| `ReactiveOptions` | `reactive()`'s options: `persist` with `persistKey` |
| `EffectOptions` | `effect(compute, apply, options?)`'s options: `defer` |
| `PersistStorage` | `'local' \| 'session'`, the `persist` values |
| `Selection<Key>` | What `selection()` returns, for [selected items](#selected-items); `Key` types `keys` and `set()` |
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
| `StoreStatus` *sync* | A store's [sync status](#store-status) (`@name::status`) |
| `SyncPolicy` *sync* | A store's sync config |
| `SyncRequest` *sync* | `push()` / `pull()` options |

## Silent pitfalls

The development build catches most authoring mistakes. The ones below are easy to miss: nothing throws, and the most you get is a warning in development.

### Markup and triggers

- **Modifiers need a pipe:**<br>`click.debounce-[400ms]` is one event named `click.debounce` and never fires. Write `click|debounce-[400ms]` (see [modifiers](#modifiers)).
- **The render item is always `~item`:**<br>`~` takes no other name: `~row.title` reads `undefined` and writes nothing.
- **Key names are exact:**<br>`key-[entr]` never fires, and `keydown|enter` (no `key-[]`) fires on every key, and only a dev warning says why. `key-[ctrl]` is wrong: the key name is `control`, the modifier is `ctrl`.
- **`rz-model` never creates a field:**<br>Writing to a missing key warns and does nothing. Declare the field in the initial state, even as `''`.
- **URLs can read as methods:**<br>A relative URL spelled like an HTTP method is read as one: write `./query`, not `query`.
- **Changing a directive attribute does nothing:**<br>Rouse reads most directives once, when the element binds. Replace the element to rebind it. Only the attributes that configure a request are read fresh each time (see [what Rouse watches](#what-rouse-watches)).
- **Some events fire off the element:**<br>`visibilitychange` fires on `document`, on both show and hide: use `page-visible` or `page-hidden`. `load|window` never fires if the app starts after load; use `ready`.

### Reactivity and effects

- **Scope state isn't reactive by default:**<br>A plain field or `let` returned from setup renders once and never updates; return a `reactive` object, or a `signal` behind a getter. Don't return the bare signal: a binding calls it and overwrites its value (see [reactivity](#reactivity)).
- **Only plain objects and arrays are reactive:**<br>`reactive()` returns `Map`, `Set`, `Date`, and class instances unproxied. Changes inside them never update bindings.
- **Late effects outlive the scope:**<br>An `effect` created in a handler, in a timer, or after an `await` isn't stopped on teardown. Stop it when `term` aborts.
- **`batch()` ends at the first `await`:**<br>Writes after an `await` inside the callback run unbatched, and only a dev warning says so. Batch the synchronous writes on each side of the `await` separately.
- **An accidental function return runs as a cleanup:**<br>This applies to `effect(fn)` and to the `apply` of `effect(compute, apply)`: a returned function runs before every re-run and on stop. A concise arrow returns one without meaning to, as in `effect(() => state.onSave)` or `effect(compute, (v) => handlers[v])`. Use a block body. `compute` is never affected: its return is a value.
- **`compute` tracks only what it reads:**<br>`effect(() => state.items, apply)` misses a `push`, and returning the same proxy compares equal, so mutations never reach `apply`. Return what matters: `state.items.length` or `[...state.items]`.
- **`compute` must return a value:**<br>Without `return` it yields `undefined` every time, and `apply` runs once and never again.
- **Unbatched writes each run `apply`:**<br>`effect(() => [state.query, state.page], apply)` runs `apply` twice when a handler writes both fields. Wrap the writes in `batch()`.
- **`apply` doesn't see its own writes:**<br>When `apply` writes what `compute` reads, the effect doesn't re-run: `apply` never sees the written value, and the next `prev` is the value before the write. Normalize where the value is written.

### Lists

- **Duplicate keys drop items:**<br>An item whose `rz-key` value repeats an earlier item's isn't rendered, and only a dev warning says so.
- **Moving a keyed item takes one `batch()`:**<br>`items.push(items.shift())` is two writes, and the first removes the item, so its instance is rebuilt without its input values or nested scope state. A swap also passes through a duplicate key and warns. Write `batch(() => items.push(items.shift()))` (see [keys](#keys)).

### Scopes and loading

- **Scope listeners and requests are app-wide:**<br>`app.on` in a scope listens on the whole app unless you pass `host` first, and lasts as long as the app without `signal: term`. `app.fetch` likewise keeps running after teardown without `signal: term`.
- **A removed element doesn't hear its own teardown:**<br>Removing an element fires its remaining events (`rz:scope:disconnect`, the teardown `rz:sse:close`, an in-flight request's terminal events) from `app.root`. A listener on the element or a removed ancestor misses them. Use `app.on` and match `e.detail.host` or `e.detail.config.triggerEl`. Inside a scope, clean up with `term` instead.
- **Plugin markup needs its plugin:**<br>Without `sync` or `sse` installed in that app, `rz-push`, `rz-pull`, `@store::status`, a store endpoint, `rz-sse`, and `sse-[name]` do nothing. The production build doesn't warn.
- **Removing a root doesn't end its app:**<br>Its scopes, listeners, and streams keep running. Call `app.destroy()` first.
- **Register before scanning:**<br>Register scopes and stores before the markup that names them is scanned. A store that a scope's setup creates is too late for bindings that attach first: those outside any scope, and those in enclosing or earlier scopes. Registering a scope later doesn't attach it to elements already skipped, and a store registered later stays `undefined` in those bindings for good.
- **Setup is too early for events and store writes:**<br>An event dispatched during setup misses every directive that attaches after it, including the scope's own. A store write there can miss `edit` triggers that attach later too, depending on whether anything already watches the store. Do both in `connect()` (see [lifecycle hooks](#lifecycle-hooks)).

### Requests and responses

- **HTML needs a destination:**<br>Without `rz-place`, an HTML response or unnamed stream message isn't placed, and nothing warns (see [placing HTML](#placing-html)).
- **A shared URL needs `Vary`:**<br>Set `Vary: Rouse-Request` on both responses whenever a URL can return either a full page or a fragment, and give each its own `ETag` if you send one (see [full pages and fragments](#full-pages-and-fragments)).
- **A removed trigger's response still lands:**<br>Removing a trigger doesn't cancel its request. A slow response can overwrite newer content in a shared target. Give competing triggers a shared `rz-request="abort-key: …"`.
- **A `response` interceptor must return a value:**<br>Its return replaces `data`, so returning nothing sets `data` to `undefined`.
- **CORS must allow the request:**<br>A cross-origin server must list every header the app adds in `Access-Control-Allow-Headers`, or the request fails as `NETWORK_ERROR`. A push also needs `Content-Type` there and `PATCH` in `Access-Control-Allow-Methods`.
- **Cross-origin responses can't direct Rouse:**<br>`Rouse-*` headers from another origin are ignored, whatever CORS exposes (see [response headers](#response-headers)).
- **Scripts in placed HTML don't run:**<br>`rz-place`, `Rouse-Place`, `rz-sse`, `rz-html`, and `app.place` insert HTML through `innerHTML`, which never runs `<script>`. Put behavior in a scope; the fragment's directives still bind.
- **Sanitize in `rz:dom:place:before`:**<br>Set `e.detail.payload` to the cleaned HTML. A sanitizer in a `response` interceptor misses stream messages and `app.place()` content, which never reach it. `rz-html` doesn't fire the event either, so sanitize the value before you bind it.

### Stores and sync

- **Saved values beat changed defaults:**<br>A persisted field restores its saved value on reload, so a new default, or an initial value read from a `data-*` attribute, applies only while nothing is saved. A field removed from the initial object also comes back from saved data.
- **Null in a payload deletes:**<br>A store can hold `null`, but a pushed `null` removes the field on the server, and a `null` in a response or deposit removes the key from the store. A server serializer that omits empty values (Go `omitempty`) can never clear a field (see [updating from the server](#updating-from-the-server)).
- **A local `delete` never reaches the server:**<br>A push leaves the missing key out, so the server keeps it, the store reads clean, and the key comes back with the next response that includes it. Set the key to `null` instead (see [pushing](#pushing)).
- **Push isn't plain JSON:**<br>Push bodies are sent as `application/merge-patch+json` by default. A server parsing only `application/json` (Express `express.json()`) sees an empty body. Accept that type on the server, or set `Content-Type` in the store's `rz-headers` (see [pushing](#pushing)).
- **A login page can count as a save:**<br>A redirect to a login page that answers `200` marks the pushed store clean. Answer an expired session with `401` (see [expired sessions](#expired-sessions)).
- **Edit triggers watch data fields:**<br>`edit-[@store.key]` filters on data fields. Watching an accessor's key never fires, because a setter writes its underlying field (see [trigger sources](#trigger-sources)).

### Streams

- **Stream events stay local:**<br>`sse-[name]` hears only its own element's stream and descendants. A listener beside the stream's element, or inside it, needs `sse-[name]|root`.
- **An empty message is still placed:**<br>A heartbeat sent as an empty `data:` line clears an `innerHTML` target. Send a comment line such as `: ping` instead (see [messages](#messages)).
- **Closing needs a stream on the same element:**<br>`rz-close` does nothing without `rz-sse` beside it.
- **Streams send no headers:**<br>`rz-headers`, `rz-request`, and interceptors don't apply to `rz-sse` (see [server-sent events](#server-sent-events)).
