# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Support arrays in `rz-class` state: a path that resolves to an array of class names applies them like a space-separated class string, skipping falsy entries.

### Changed

- **Breaking:** Start scopes as soon as Rouse finds them, instead of waiting for their `rz-wake` trigger (`ready` by default). This changes the startup order on page load and in inserted markup:
  - Set up and connect scopes before `app.start()` returns, rather than a frame later. Register the stores, interceptors, and listeners they depend on before calling it.
  - Run `connect()` after every scope and directive in the scan is attached so listeners don't miss events. Dispatch events and write to stores in `connect()` instead of in setup.
  - Fire already-satisfied `ready` and `media` triggers after `connect()`. `app.on` no longer calls their callback before it returns.
  - Bind inserted markup before setting up the scopes inside it. A store created in an inner scope's setup no longer resolves in the outer scope's bindings; register it with `app.store()` before `start()`.
  - Send `ready` requests in document order instead of every `rz-fetch` first. To send one before another, put its element first.
- **Breaking:** Report every error thrown in an `effect()` or its cleanup through `reportError()`, instead of throwing it from the `effect()` call or the write that triggered it, so other effects and bindings still update. Move a surrounding `try`/`catch` into the effect.
- **Breaking:** Stop placing HTML from a fetch or stream into the requesting element by default. Name a destination with `rz-place` or `Rouse-Place`, such as `data-rz-place="innerHTML"` to keep the old behavior.
- **Breaking:** Place an empty HTML response even when it has `Content-Length: 0`, clearing an `innerHTML` target, and read an empty text or HTML body as `''` instead of `null`. Send a `204` to leave the page alone.
- **Breaking:** Require a position in `rz-place` and `Rouse-Place`, so a selector alone no longer replaces the target's content. Write `innerHTML: #results` instead of `#results`.
- **Breaking:** Require a position in `app.place()`, as the second argument. Replace `app.place(target, html)` with `app.place(target, 'innerHTML', html)`, and `app.place(target, html, { position })` with `app.place(target, position, html)`.
- **Breaking:** Limit `rz-deposit` and `Rouse-Deposit` to one store. To update several from one response, call `app.stores.deposit()` for each one.
- **Breaking:** Stop running `error` interceptors for canceled requests, matching the `:error` events. To clean up after a cancellation, listen for `rz:fetch:end`, or `rz:push:end` and `rz:pull:end` for sync.
- **Breaking:** Disallow nested apps: `rouse()` and `start()` throw when an app root is inside another app's root or contains one, including the default `document.documentElement` root. Give each app its own self-contained root or merge the regions into one app.
- Release the root, remove `app.on` listeners, cancel in-flight requests, and close streams when `app.destroy()` is called before `start()`, instead of doing nothing.
- Make `app.stores`, `app.fetch`, `app.on`, and `app.isReady` read-only.
- Fire a `timeout` trigger with a delay of `0` on the next task, matching `setTimeout`, instead of never firing.
- Ignore the `outside` modifier on `sse-[name]` triggers.

### Removed

- **Breaking:** Remove `rz-wake`, the `wake` trigger, and the `wake` option. Replace the trigger with `ready`, and defer work with a later trigger, such as `rz-fetch="intersect|once: /comments"` or `app.on(host, 'intersect', …)` in setup.
- **Breaking:** Remove the `interact` trigger. Use `pointerover focusin` instead.
- **Breaking:** Remove `ctx.scan(node)` from the scope setup context. Rouse binds inserted markup on the next microtask, so replace `box.innerHTML = html; ctx.scan(box)` with `box.innerHTML = html; await Promise.resolve()`.
- **Breaking:** Remove `null` as a value of `rz-place` and `Rouse-Place`. Delete the attribute, or send a `204` to skip placement for one response.

### Fixed

- Prevent a `Rouse-Place` position with no selector, such as `delete`, from replacing or removing the whole app when `app.fetch` has no `triggerEl`. Send a selector instead, as in `delete: #row`.
- Ensure a request inside a scope sends the scope's current state on page load and from scoped `rz-render` rows, instead of omitting `rz-send` paths or sending the value from before an `rz-model` edit.
- Log an error thrown by a binding, such as `rz-text` on a failing getter, instead of aborting `app.start()` or leaving other bindings unbound, stale, or never torn down.
- Ensure a `computed()` or a `reactive()` object or store getter that throws does so on every read, and re-run the effects and bindings that read it once it recovers.
- Bind the directives of a scope on any top-level element of an `rz-render` instance, and resolve `rz-send` paths against that scope's state.
- Resolve `~item` and the handler's `render` for scopes inside `rz-render` instances instead of leaving both empty.
- Bind `this` to the owning scope in scope methods and setters used inside an `rz-render` instance, fixing `#private` field access.
- Release the abort-signal listener of an `app.on` listener removed through its returned function, preventing a memory leak on the app's signal until `destroy()`.
- Read an `rz-fetch` element's `href` or `action` when its trigger fires, allowing a request to follow a URL set or changed after mount, such as by `rz-attr`.
- Merge `headers` per key in `app.stores.config()`, preventing it from dropping headers set earlier, such as a store script's `rz-headers`.
- Ignore an app-wide `Content-Type` header on pushes, keeping `application/merge-patch+json` unless the store's `rz-headers` or `push()` options set another.
- Cancel a submit button's form submission when `rz-fetch`, `rz-push`, `rz-pull`, or `rz-sse` handles its `click`, preventing a race between the request and the native submission.
- Remove an `rz-style` property bound to `false`, matching `rz-attr`, instead of leaving the old value in place.
- Read properties of `''`, `0`, and `false` render items as JavaScript does, so `~item.length` on an empty string returns `0` instead of `undefined`.
- Report a push or pull URL that can't be parsed as `INVALID_REQUEST` on `status.error`, matching fetch, instead of `INTERNAL_ERROR`.

## [0.19.0] - 2026-12-19

### Added

- Support `rz-render` on `<defs>` inside `<svg>`, rendering instances as SVG elements after `<defs>` in document order.
- Add `page-visible` and `page-hidden` trigger sources that fire when the page becomes visible or hidden.
- Add `resend()` and `signal` to `error` interceptors for retrying a failed fetch, push, or pull.
- Support `rz-request` on store scripts, applying its options to every push and pull of the store.
- Export the `FetchRequest`, `RouseResponse`, `RequestError`, `RequestInterceptor`, `ResponseInterceptor`, and `ErrorInterceptor` types from `rousejs`.

### Changed

- **Breaking:** Bind directives outside a scope before scopes when adding markup to a running app, matching initial load, so `rz-on` catches scope and request events and `ready` requests read `rz-model` values. A store created in a scope's `setup` no longer resolves for those outer directives; register it with `app.store()` before `start()`.
- **Breaking:** Dispatch the `Rouse-Trigger` event after a fetch, push, or pull applies its response, right before `:end`, so listeners see the placed HTML and the updated store. A trigger element that the response replaces or removes dispatches it from its nearest remaining ancestor.
- **Breaking:** Fail a request with an unserializable body or an invalid header as `INVALID_REQUEST`, which now runs `error` interceptors. Match `error.code === 'INVALID_REQUEST'` instead of `INTERNAL_ERROR`.
- **Breaking:** Ignore `Rouse-*` response headers on cross-origin responses; only the app's own server can direct Rouse.
- **Breaking:** Throw when `app.store()` or `app.stores.update()` receives a class instance, `Map`, `Date`, or other non-plain object, which previously created a store that never updated the DOM.
- **Breaking:** Clear request options set with `app.stores.config()`, such as `timeout`, when a re-declared store script omits them, matching endpoint and header behavior.
- **Breaking:** Keep unsaved top-level edits when a pull arrives instead of overwriting them. The store stays dirty and `revert()` restores the server's value; to discard local edits, call `app.stores.revert(name)` before `pull()`.
- Fall back to `HTTP <status>` instead of `Request failed` for HTTP error messages when the response has no status text (such as HTTP/2 and HTTP/3).
- Match placement positions case-insensitively in `rz-place`, `Rouse-Place`, and `app.place()`, and skip unknown positions with a development warning instead of replacing `innerHTML`.
- Apply `abortKey` to requests that fail before sending (such as `INVALID_REQUEST` or a throwing `request` interceptor), replacing any older request with the same key.
- Fail a request as `INTERNAL_ERROR` when a `response` or `error` interceptor throws, skipping the `error` phase so it can't rerun the chain or retry a successful response.

### Removed

- **Breaking:** Remove `app.stores.has()`. Use `app.stores.get(name) !== undefined` instead.
- **Breaking:** Remove `createKey()`. Use `crypto.randomUUID()` to key client-created items.
- Remove the `none` trigger source.

### Fixed

- Stop a nested app's `rz:app:ready` from firing the outer app's `ready` triggers, which ran early and then never ran when the outer app became ready.
- Bind markup passed to a scope's `scan()` when called from `connect()`, an `rz:scope:connect` listener, or a handler that runs while the scope mounts, instead of ignoring the call.
- Bind an element once when a trigger that fires during binding, such as `ready`, calls `scan()` on a subtree containing it, preventing stack-overflow recursion.
- Keep the error when an `error` interceptor returns anything but an object, instead of ending the failed request as a success or replacing the error with that value. A logging interceptor no longer places an error body in the page or marks a failed push as saved.
- Preserve bindings created by `scan()` inside an `effect()` across effect re-runs.
- Refuse `Rouse-Redirect` URLs that aren't `http:` or `https:`, preventing `javascript:` URLs from executing.
- Ignore `__proto__` keys in store data, so parsed JSON can no longer replace an object's prototype (in a store or its saved copies) or merge fields into a store without re-running effects.
- Report a cancellation, timeout, or dropped connection during response body download as `CANCELED`, `TIMEOUT`, or `NETWORK_ERROR` instead of `PARSE_ERROR`, so replaced requests fire `:abort`.
- Use the default wait when a `debounce` or `throttle` wait can't be read, instead of turning the strategy off.
- Keep the app `timeout` when an `rz-request` `timeout` can't be read, instead of disabling the timeout for that fetch.
- Scope `abortKey` to the app, so a request doesn't cancel or block a request with the same key in another app on the page.
- Fix `rz-push` on an `edit` trigger dropping an edit made during an in-flight push when the edit returns the store to its pre-push data.
- Pass reactive items to both arguments of a `toSorted()` comparator and to the first accumulator of `reduce()` or `reduceRight()` without an initial value, so effects and computeds re-run when any item changes.
- Ensure reactive array `length` and `Object.keys()` reads re-run when an index write past the end grows the array or a write or `delete` fills or empties a slot, preventing stale values.
- Report an edit inside a nested object under every top-level key and store that holds the object, so `edit` triggers and dirty status follow a moved object, and an edit to an object removed from its store fires nothing.
- Cancel in-flight requests on `app.destroy()` (fetch, push, and pull, including writes), so a destroyed app fires `:abort` instead of routing late responses into its DOM and stores.
- Stop a request from aborting an in-flight write that shares its `abortKey` through a `:config` listener, a `request` interceptor, a store pull, or slow async interceptors. The newer request is canceled instead.
- Skip `rz-fetch`, `rz-push`, and `rz-pull` triggers on a control inside a disabled `<fieldset>`, matching how a disabled control behaves.

## [0.18.0] - 2026-11-26

### Added

- Add `plugins` option to `rouse()` to install optional features per app (`rousejs/sync`, `rousejs/sse`, or CDN `dist/{sync,sse}[.min].js` from the same release).
- Add `persist` and `persistKey` options to `reactive()` and `app.store()` for persisting state to `localStorage` or `sessionStorage` across page loads.
- Add `batch(fn)` to group reactive writes; effects and bindings are deferred until the outermost batch completes.
- Add `effect(compute, apply, options?)` to track `compute` and run `apply(value, prev, stop)` untracked on change (supports `defer: true`).
- Add `selection(options?)` to track selected `rz-render` items without mutating list data; bindings and handlers reference its methods directly (e.g., `active: days.isSelected`, `click: days.toggle`).

### Changed

- **Breaking:** Move store sync to the `sync` plugin (`import { sync } from 'rousejs/sync'`), covering `rz-push`, `rz-pull`, `@store::status`, store endpoints/request options, `app.stores` sync methods, and the `StoreStatus`, `SyncPolicy`, and `SyncRequest` types.
- **Breaking:** Move server-sent events to the `sse` plugin (`import { sse } from 'rousejs/sse'`), covering `rz-sse`, `rz-close`, `sse-[name]` triggers, and `app.sse()`.
- **Breaking:** Rename the render item reference from `%` to `~item` (e.g., `%.field` becomes `~item.field`), matching `@store` prefix syntax.
- **Breaking:** Route the final response of a browser-followed redirect to `rz-place` or `rz-deposit` instead of navigating the page (use the `Rouse-Redirect` header for full-page redirects).
- **Breaking:** Send the `Rouse-Request` header only on same-origin requests. Set it explicitly for cross-origin APIs via `rouse({ headers: { 'Rouse-Request': 'true' } })` or `data-rz-headers="Rouse-Request: true"`.
- **Breaking:** Stop placing a string body from a fetch response with a JSON `Content-Type` as HTML. Send HTML as `text/html`.
- **Breaking:** Stop cancelling a link's navigation or a form's submission on `rz-on` triggers. Add `prevent` to cancel it: `data-rz-on="click|prevent: open"`.
- **Breaking:** Type `config` as read-only on the `:start`, `:abort`, and `:end` request events. Move an edit from one of those listeners to `:config`, which fires earlier with the same object.
- Accept any state path as an `rz-on` handler, including nested scope paths (`actions.save`) and render item paths (`~item.toggle`).
- Report a fetch that can't be sent as written (a body on GET or HEAD, or a missing or unresolvable URL) as `INVALID_REQUEST` instead of `INTERNAL_ERROR`.

### Removed

- **Breaking:** Remove `app.stores.dirtyRoots()`. Read the store status object instead, which holds the same keys.
- **Breaking:** Remove `app.stores.reset()`. Use `app.stores.revert(name)` to discard unsaved edits, `app.stores.update(name, data)` to replace state cleanly with server-confirmed data, or assign cloned defaults directly to mark them dirty for push.
- **Breaking:** Remove per-item relocation through a `renderTarget` field in `rz-render` item data. Render each destination from its own list: `<template data-rz-render="@board.done" data-rz-key="id">`, with a `done` getter on the store that filters `cards` by column.
- **Breaking:** Remove `rousejs/dev` and `rousejs/min` entry points. `rousejs` now resolves via the `development` export condition (default in Vite; pass `--conditions=development` in esbuild).
- **Breaking:** Remove the `REDIRECTED` error code; cross-origin redirects now route their final response unless `redirect: error` is set in `rz-request`.
- **Breaking:** Remove the `Rouse-Push-Url` response header. Use `Rouse-Replace-Url` to update the URL in place, or `Rouse-Redirect` to navigate and add a history entry.
- **Breaking:** Remove the `Rouse-Sync` and `Rouse-Store` request headers from push and pull so a cross-origin pull doesn't force a CORS preflight. Read the request method for the operation and route by URL. The store name can be added to the store's `headers` option if needed.
- **Breaking:** Remove `rz:scope:init` and `rz:scope:destroy`. Use `rz:scope:connect` (post-binding) and `rz:scope:disconnect` (post-teardown), or wrap the setup function in `app.scope()` to run pre-binding logic.
- **Breaking:** Remove content-typed events (`rz:fetch:success:{html,json,file}`, `rz:fetch:error:{html,json,file}`, `rz:sse:message:{html,json}`). Listen to `rz:fetch:success`, `rz:fetch:error`, or `rz:sse:message` and branch on `detail.data` instead.

### Fixed

- Fire `rz:fetch:success` or `rz:fetch:error` before `Rouse-Redirect` navigates the page, ensuring a terminal event precedes `:end`.
- Let the browser handle link clicks with Ctrl, Cmd, Shift, or Alt held on network directive triggers and `prevent` triggers unless the trigger explicitly names a modifier (`click|ctrl`).
- Cancel native navigation only for network directive triggers listening on the link or form itself, so a trigger with `outside`, `window`, `document`, or `root` doesn't block every link click or form submit on the page.
- Allow `rz-sse` streams closed by a prevented `rz:sse:error` or rejected connection to reconnect when triggered again or mounted on a new element.
- Route server-sent events named `open` or `error` to `sse-[open]` and `sse-[error]` triggers instead of treating them as connection lifecycle events.
- Include form-associated custom elements, `formdata` listener entries, `dirname` values, and empty file inputs in form payloads, matching native form submission.
- Fire `edit` triggers when an effect mutates a store in response to a framework write (sync response, deposit, `update()`, or `revert()`).
- Ensure a key that an `rz:store:patch:before` listener rewrites or removes in a push, pull, or deposit reads dirty while it differs from the server's value, so the next push sends it.
- Honor `toJSON()` when snapshotting store and `rz-send` data, so a `Date` is sent as its ISO string instead of `{}`, and a store holding a `Date`, `Map`, or `Set` reads clean and applies sync responses.
- Mark stores dirty and fire `edit` triggers when mutating array items retrieved via array methods (`find()`, `map()`, `for...of`), including `rz-model` bindings on `rz-render` items (`~item.done`).
- Return the reactive proxy from in-place array mutators (`sort()`, `reverse()`) so chained writes remain tracked.
- Rebind elements re-inserted into the same scope after their directives were skipped, and rebind elements moved across apps regardless of initialization order.
- Keep elements mounted when they move within their app (drag and drop, reordering, or a nested app's root), so scopes keep their state, store scripts keep unsaved edits, `ready` triggers don't fire again, and bound directives follow the scope they land in.
- Preserve nested scopes, standalone directives, focus, and active CSS transitions when reordering keyed `rz-render` items using `moveBefore()` (in browsers where supported).
- Tear down removed `rz-render` instances before reordering remaining items to avoid shifting trailing instances.
- Ignore non-function return values from `effect` callbacks instead of throwing on subsequent runs, and execute cleanup functions when an effect stops itself.

## [0.17.0] - 2026-11-14

### Added

- Add `host` to the `rz:scope:connect`, `rz:scope:disconnect`, and `rz:scope:destroy` details, identifying the scope when the event fires from `app.root`.

### Changed

- **Breaking:** Upgrade alien-signals to 3.2.1, introducing automatic cleanup execution for functions returned from `effect` callbacks. Returned functions now run before each re-run and when the effect stops, including on scope teardown.
  - Update accidental returns in concise arrow functions to use a block body: change `effect(() => state.onSave)` to `effect(() => { state.onSave; })`.
- **Breaking:** Dispatch lifecycle events from `app.root` when the target element has left the DOM, ensuring `app.on` hears scope teardown, `rz:sse:close`, and the late events of a request from a removed trigger element.
  - Listeners on the detached element or its removed ancestors no longer catch these events. Use `app.on` and filter on `e.detail.host` or `e.detail.config.triggerEl`.

### Fixed

- Ensure reactive array index reads (`arr[i]`, `i in arr`) re-run on reordering mutators and `length` truncation. Index accessors now track all array mutations, matching iterator behavior and preventing stale values.
- Return class instances in reactive state unproxied, matching the documented behavior and preventing `TypeError` exceptions in methods accessing private `#fields`. Changes inside a class instance no longer update bindings.
- Route the response of a trigger element removed while its request is in flight, applying `rz-place`, `rz-deposit`, `Rouse-Place`, and `Rouse-Deposit` instead of silently dropping it.
- Clear the dirty flag on a top-level store key the server deletes with `null` in a push, pull, or deposit response, preventing the store from reading dirty indefinitely.
- Prevent an outer app's scope from binding the directives of a nested app inside it, which bound them against the outer app's stores and fired the nested app's `wake` triggers when the outer scope connected.
- Cancel a scope's pending `rz-wake` gate when its host leaves the DOM or the app is destroyed, preventing setup from running on a detached host whose instance never tears down.
- Allow a `request` interceptor to return nothing in the `RequestInterceptor` type, matching the runtime and the documented in-place edits.
- Type `config` with required `url`, `method`, and `headers` in interceptors and in the `:config`, `:start`, `:abort`, and `:end` request event details, so in-place edits like `config.headers.X = …` type-check.

## [0.16.0] - 2026-11-05

### Added

- Add `app.stores.dirtyRoots(name)`, which returns a store's root keys holding unsaved changes.
- Add the `rz-disable` directive to disable elements while a request from the host element is in flight. Takes a CSS selector, or targets the host element when empty.
- Add read-only `%::index` (zero-based) and `%::position` (one-based) namespaces to read a rendered instance's current position, e.g. `data-rz-text="%::position"`.

### Changed

- **Breaking:** Treat `%` as the render item's own reference, the way `@cart` names a store, so a dot separates it from a field. `%name` is now `%.name`; bare `%` still refers to the whole item.
- **Breaking:** Set `%` to the rendered value in `rz-render`'s number and boolean modes, instead of `undefined`.
- **Breaking:** Rename store status `dirtyKeys` to `dirtyRoots`.
- **Breaking:** Change the second argument of `app.stores.isDirty()` from a path to a root key, matching `status.dirtyRoots`. To check a nested path, compare against `app.stores.baseline(name)`.
- **Breaking:** Stop a deposit from marking a store's unsaved changes as saved. A deposit, from `data-rz-deposit` or `app.stores.deposit()`, now marks only the values in its payload as saved, the way a pull does.
  - `reset()` no longer restores deposited data. It restores the state the store started with.
  - To mark the whole store as saved after a deposit, call `app.stores.commit(name)`.
- **Breaking:** Resolve `config.url` against `baseUrl` before `rz:fetch:config`, `rz:push:config`, and `rz:pull:config`, so listeners and interceptors see the absolute URL that's sent.
  - Push and pull configs now always carry `url`.
  - `url` and `method` no longer live in `rz:*:config` details. Read from `e.detail.config` instead.
- **Breaking:** Merge a request interceptor's return value into the config instead of replacing it. To remove a field, set it to `undefined`.
- **Breaking:** Stop rolling stores back to their last synced state on a failed push.
  - Unsent changes stay dirty with `status.error` set.
  - The `rz:store:patch:rollback` event is no longer dispatched.
  - To roll back on failure, use `revert()` on `rz:push:error`: `app.on('rz:push:error', (e) => app.stores.revert(e.detail.storeName))`.
- **Breaking:** Move trigger source arguments into `app.on` event descriptors:
  - Update `app.on('interval', fn, { arg: '10s' })` to `app.on({ interval: '10s' }, fn)`.
  - Omit `@` from JS `edit` targets: use `app.on({ edit: 'cart.items' }, fn)`.
- **Breaking:** Require an explicit store target on the `edit` trigger source. Directives no longer infer the store from the subject, so use `data-rz-push="edit-[@cart]: @cart"` instead of `data-rz-push="edit: @cart"`.
- **Breaking:** Make `app.stores.onEdit` internal. Migrate to `app.on({ edit: 'cart' }, fn)`.
- **Breaking:** Require store-writing directives on a `<script data-rz-store>` to name their store.
  - `rz-push` and `rz-pull` require a store subject: use `data-rz-pull="ready: @cart"` instead of `data-rz-pull="ready"`.
  - `rz-deposit` no longer falls back to the script's own store when it's missing or empty. Add `data-rz-deposit="@cart"` to keep depositing into it.
  - `data-rz-deposit="null"` no longer opts out of anything, since there's no default.
- **Breaking:** Stop accepting `class` and `style` in `rz-attr`. Use `rz-class` and `rz-style` instead.
- **Breaking:** Mount the app on `document.documentElement` by default instead of `document.body`, so a `<script data-rz-store>` in `<head>` declares its store. Pass `root: document.body` to keep the old boundary.
- Pass the scope instance in `rz:scope:destroy`, as the other scope events do.
- Export `LifecycleEventMap` to type lifecycle event details.

### Removed

- **Breaking:** Remove nested path support from store sync. A push or pull now syncs the whole store.
  - `data-rz-push` and `data-rz-pull` no longer accept path values, so `@user.profile` doesn't bind anything. Use `@user`.
  - The `nestedPath` option of `app.stores.push()` and `app.stores.pull()` is gone.
  - The `Rouse-Path` header is no longer sent.
  - `rz:store:patch:*` event details no longer carry `nestedPath`.
  - A store path can still be used with an `edit` trigger to push only when that part changes: `data-rz-push="edit-[@user.profile]: @user"`.
  - A server can target a store slice with a response that nests the change, e.g. `{"profile":{"name":"Bob"}}` updates `profile.name` and leaves the rest untouched.
- **Breaking:** Remove the `overrides` option from `app.stores.push()` and `app.stores.pull()`. Pass request options directly, consistent with `app.fetch()`, e.g. `app.stores.push('user', { indicator: '#save', timeout: 5000 })`.
- **Breaking:** Remove `method` from `rz-request`. Put the method in the `rz-fetch` subject, as in `click: POST /save`.
- Remove the automatic retry of `GET`, `HEAD`, `OPTIONS`, and `QUERY` requests that fail before a response arrives.

### Fixed

- **Breaking:** Write booleans on `aria-*` attributes in `rz-attr` as `"true"` or `"false"` instead of an empty value or removing the attribute, producing valid ARIA.
- Reject stores seeded with anything other than an object (via `app.store()`, `app.stores.update()`, or `<script data-rz-store>`). Arrays at the root break dirty tracking and store sync, so wrap a list in an object.
- Fix store events and sync config when a `<script data-rz-store>` is replaced or removed in the DOM.
- Stop a programmatic push or pull on a store created in JS from adding the `rouse-request` class to the app root. Set the `indicator` option to mark an element during a sync.
- Resolve a relative `baseUrl`, such as `rouse({ baseUrl: '/api' })`, against the document URL to prevent requests from failing.
- Stop removed stores from notifying `edit` listeners, triggering `edit` pushes, or applying an in-flight sync response.
- Prevent an inner app's response event from bubbling up to an outer app's router where it would be routed a second time.
- Honor a caller-provided `signal` option on requests with an `abortKey` or `triggerEl` (and every `pull`), ensuring scope teardown (`signal: term`) cancels in-flight requests.
- Report a read replaced by a newer request as `CANCELED` (firing `rz:*:abort`) when the replacement starts while its response body is still downloading, instead of `NETWORK_ERROR`.
- Release an outer app's bindings on elements inside an app mounted after the outer app started, preventing a race condition where both apps write the same DOM nodes.

## [0.15.0] - 2026-10-15

### Added

- Add the `rz-send` directive to send values with a fetch. Accepts a comma-separated list of sources: store, scope, and render item paths, CSS selectors written as `selector: <css>`, and inline JSON.
  - A field or form element sending the request includes its own values first.
  - GET and HEAD requests send the values as query parameters; other methods send them as the body.
  - A name shared by more than one field (other than a radio group) is always sent as a list.
  - When two sources produce the same key, the later one wins.
- Add support for the HTTP QUERY method: `data-rz-fetch="input: QUERY /search"`, or `method: query` in `rz-request`.
- Add a `submitter` fetch option, which lets you submit a form programmatically as if the button were pressed: `app.fetch(url, { triggerEl: form, submitter: button })`. If present, the button's `formaction`, `formmethod`, and `formenctype` are honored, and its name and value are sent with the form's fields.
- Add `app.place(target, content, options?)` to place HTML from JavaScript. `target` is an element or a CSS selector. A selector is matched within the app root, including the root itself, and every match receives the content. `options.position` defaults to `innerHTML`. Returns `false` when nothing was placed.
- Add `ctx.app` to give scopes a direct reference to the app they're mounted in.
- Add a `signal` option to `app.sse(url, { signal })` and `app.interceptor(phase, fn, { signal })`. Aborting it closes the stream or removes the interceptor. Inside a scope, pass `signal: term` to end either with the scope, consistent with `app.on` and `app.fetch`.
- Accept `null` for `rz-place` and `rz-deposit` to suppress routing a response. Events still fire, so a listener can handle the payload. The `Rouse-Place` and `Rouse-Deposit` headers accept `null` as well.
- Accept an element as the `indicator` request option, in addition to a CSS selector.
- Export `RouseApp` for type annotations and `instanceof` checks.

### Changed

- **Breaking:** Encode a fetch body built from an element's values according to its declared type. A `Content-Type` header comes first, either from `rz-headers`, the app config's `headers`, or `headers` passed to `app.fetch`. Otherwise, Rouse uses the submitting button's `formenctype` or the form's `enctype`, and falls back to `application/x-www-form-urlencoded`.
  - A form with `rz-fetch` now sends what its `enctype` declares, instead of `multipart/form-data`.
  - A single field with `rz-fetch` sends `application/x-www-form-urlencoded` instead of JSON unless a JSON `Content-Type` is declared.
  - A `Content-Type` set in a request interceptor doesn't change the encoding, since interceptors run after the body is built.
  - Values the encoding can't carry are left out, such as nested objects in form data and files outside multipart.
- **Breaking:** Fail a GET or HEAD request that carries a body, instead of sending it without the body. The response carries an error. Pass query values as `params`, or use an HTTP method that takes a body.
- **Breaking:** Replace the URL's existing values for a `params` key instead of adding to them. A list still sends one entry per value.
- **Breaking:** Scope `sse-[name]` triggers to the element they're written on. A trigger hears the element's own stream and the streams of elements inside it, so `data-rz-close="sse-[done]"` no longer closes a stream when a different stream sends `done`. Add the `root` target modifier to hear every stream in the app: `data-rz-pull="sse-[cart-updated]|root: @cart"`.
- **Breaking:** Rename the `rz-target` directive to `rz-place`.
- **Breaking:** Rename the `rz:dom:swap:before` and `rz:dom:swap` events to `rz:dom:place:before` and `rz:dom:place`, and the detail's `method` field to `position`.
- **Breaking:** Replace the `Rouse-Target` response header with `Rouse-Place` for HTML responses and `Rouse-Deposit` for JSON responses. Each takes the same value as the directive attribute it overrides, `data-rz-place` or `data-rz-deposit`.
- **Breaking:** Wait for an in-flight push or pull to succeed before sending an overlapping push, and send it only if it still carries changes the server doesn't have.
  - Fixes lost edits from `rz-push` and the `edit` trigger, which previously dropped a push made during a request.
  - `app.stores.push()` previously cancelled the push in flight. When it has to wait, its promise resolves once the store has nothing in flight and nothing left to send.
  - `rz:push:abort` no longer fires for overlapping pushes, and `app.stores.push()` ignores `abortKey`.
- **Breaking:** Rename the `rz-fetch-init` directive back to `rz-request`.
- **Breaking:** Rename `RequestError.status` to `code`. Read it as `error.code` in `rz:*:error` listeners, error interceptors, and the result of `app.fetch`.
- **Breaking:** Update the store status object:
  - Rename `loading` to `syncing`.
  - Rename `dirty`, the per-key map of dirty root keys, to `dirtyKeys`.
  - Add a `dirty` boolean that returns `true` if any keys in the store are dirty.
  - Make `error` an object that holds `code` and `message`.
- Retry `OPTIONS` and `QUERY` requests once when no response arrives, as `GET` and `HEAD` already were.

### Removed

- **Breaking:** Remove the `body` and `params` keys from `rz-request`. Send values with `rz-send`, and write static query parameters in the URL.
- **Breaking:** Remove the `form` fetch option. A form's fields are collected automatically. Pass `triggerEl: form` to send them from JavaScript.
- **Breaking:** Remove the `swap()` export. Use `app.place()`, which takes the target first and the position in an options bag: `swap(html, el, 'beforeend')` -> `app.place(el, html, { position: 'beforeend' })`
- **Breaking:** Remove `ctx.stores` and `ctx.appRoot` from scope context. Use `ctx.app.stores` and `ctx.app.root`.
- **Breaking:** Remove `ctx.fetch`, `ctx.sse`, and `ctx.on` from scope context. Call `ctx.app.fetch`, `ctx.app.sse`, and `ctx.app.on`, and pass `signal: term` to end them with the scope.
- **Breaking:** Remove `app.stores.create()` and `app.stores.elements()` from the public API. Register a store with `app.store(name, data, config)`.
- **Breaking:** Remove the multi-event array form of `app.on`. Each call takes one event name.
- **Breaking:** Remove `app.stores.elementFor()`. To listen to one store's events, listen at the app root and check `e.detail.storeName`, which works for stores created in markup or with `app.store()`.

### Fixed

- Throw from `app.interceptor` at registration when `fn` isn't a function, instead of failing on the next request.
- Pass a custom event to `app.on` callbacks if the trigger source doesn't fire an event (consistent with `rz-on`).
- Send the submitting button's name and value with a form's fields, and honor its `formenctype`.
- Stop a fetch from aborting an in-flight write under the same abort key. A new request under that key is ignored until the write finishes. Read requests still replace each other.
- Place an empty response, such as a 204, when it carries `Rouse-Place`. `Rouse-Place: delete: #row` on a response with no body removed nothing. `rz:fetch:success:html` and `rz:fetch:error:html` now fire for it with `data` set to `null`. A response without the header still places nothing.
- Keep edits made during a push dirty when the server responds with no body (such as 204), and send them in a follow-up push. They were previously marked as saved and never sent.
- Stop a nested slice push from marking unsent changes elsewhere in the same top-level field as saved.
- Keep unsaved edits dirty after a pull if the response doesn't include those fields. They were previously marked as saved.
- Stop sending a store's getter values in a push. A push now sends a snapshot of the store's data, the same values it records as saved, rather than serializing the live store.
- Send a pushed string slice as valid JSON. `data-rz-push="click: @user.name"` sent the bare text instead of a JSON string.
- Stop marking the app root busy during an `app.fetch` with no `triggerEl`. Pass `indicator` to show one.
- Skip a push of a slice the store doesn't have, instead of sending a PATCH with no body that marked the store as saved. Warns in development.

## [0.14.0] - 2026-09-25

### Added

- Add server-sent events. `data-rz-sse="[trigger]: [url]"` opens an `EventSource`, sharing the trigger grammar with the network directives. An unnamed message is a payload; a named message is an event.
- Add `app.sse(url, options?)` and `ctx.sse(url, options?)` to open a stream from JavaScript. Each returns a function that closes the stream, and closes it automatically when the app is destroyed or the scope tears down.
- Add the `rz-close` directive to end a stream; accepts one or more space-separated triggers.
- Add the `sse` trigger source, exposing named messages via bracket syntax: `data-rz-on="sse-[tick]: handler"`, `data-rz-pull="sse-[cart-updated]: @cart"`, `data-rz-wake="sse-[ready]"`, `ctx.on('sse', fn, { arg: 'tick' })`.
  - `sse-[message]` captures generic messages that don't have event names.
- Add sse lifecycle events:
  - `rz:sse:config` (once, cancelable)
  - `rz:sse:open`
  - `rz:sse:message` (plus `:json` / `:html` sub-events for unnamed messages)
  - `rz:sse:error` (cancelable; canceling suppresses the platform's reconnect)
  - `rz:sse:close` (carrying `teardown` / `released` / `canceled` / `failed`)
- Add the `rz-deposit` directive for routing JSON payloads to stores; takes one or more space-separated `@store` names.
- Accept full media queries, since the query is no longer delimited by its own parentheses: `media-[screen and (max-width: 500px)]`.
- Support an optional threshold on `intersect` (number from 0 to 1): `intersect-[0.5]`.
- Add the `wake` trigger source that fires when the nearest enclosing scope activates.

### Changed

- **Breaking:** Take trigger and modifier arguments in brackets, using the same `name-[argument]` format for both:
  - `debounce-300ms` -> `debounce-[300ms]`
  - `throttle-1s` -> `throttle-[1s]`
  - `key-enter` -> `key-[enter]`
  - `timeout|5s` -> `timeout-[5s]`
  - `interval|30s` -> `interval-[30s]`
  - `media|(min-width: 640px)` -> `media-[(min-width: 640px)]`
- **Breaking:** Move store targets out of `rz-target` into the new `rz-deposit` directive.
- **Breaking:** Replace `wait` and `query` on `TriggerOptions` with a single `arg`:
  - `app.on('timeout', fn, { wait: '5s' })` becomes `app.on('timeout', fn, { arg: '5s' })`.
- **Breaking:** Drop the params type parameter from `ScopeSetup`, `ScopeCtx`, `HandlerCtx`, and `RenderHandlerCtx`. The first type parameter is now the element type.
- **Breaking:** Fold `rz-resource` into `rz-store`. A store's optional endpoint now follows its name, separated by a colon: `data-rz-store="user: /api/user"`

### Removed

- **Breaking:** Remove trigger sources that wrapped native events on `window` or `document`: `page-loaded`, `network-online`, `network-offline`, `page-visible`, and `page-hidden`.
- **Breaking:** Remove the `{`, `#`, and `@` payload injections, along with `ctx.params`. Handlers and scope setups read data attributes off the element instead.
- **Breaking:** Remove the object shorthand from `app.scope()`; register each scope by name.

### Fixed

- **Breaking:** Stop `rz-text`, `rz-html`, `rz-model`, and `rz-render` from binding multiple comma-separated values. The first is used and a warning logged when more than one is provided, instead of binding competing values to the element.
- Reject a `text/event-stream` response body instead of reading it and causing the request to get hung up.
- Stop `rz-wake` from suppressing native navigation. A form or anchor scope element no longer swallows the `submit` or `click` that wakes it.

## [0.13.0] - 2026-08-29

### Added

- Add the `rz-indicator` directive. Takes a CSS selector for elements that receive the `rouse-request` class while a request from the host element is in flight.
- Add the `rz-resource` directive. Takes the URL a store pushes to and pulls from.
- Send three `Rouse-*` protocol headers on every push and pull: `Rouse-Sync` (`push` or `pull`), `Rouse-Store`, and `Rouse-Path` (when syncing a slice).
- Add new store helper functions:
  - `app.stores.baseline(name)` returns a copy of the last synced state, the reference point for unsaved changes.
  - `app.stores.commit(name)` sets the store's current data as the new baseline without sending anything to the server.
  - `app.stores.revert(name, path?)` discards unsaved changes by restoring from the last confirmed state.
  - `app.stores.isDirty(name, path?)` checks for unsaved store changes.
  - `app.stores.deposit(name, payload, options?)` routes a JSON response into a store.
- Add `timeout` to app config. Applies to every request; a per-request `timeout` overrides it, and `0` (the default) means no deadline.
- Add a single automatic retry on a `GET` or `HEAD` request that doesn't reach the server. The retry is immediate and not configurable.

### Changed

- **Breaking:** Consolidate the request-config directives. `rz-request` and `rz-fetch-request` become `rz-fetch-init`; `rz-push-request` and `rz-pull-request` are replaced by `rz-resource` on the store element, which takes the endpoint URL and nothing else.
- **Breaking:** Adopt [JSON Merge Patch (RFC 7396)](https://www.rfc-editor.org/rfc/rfc7396) as the store sync format in both directions. A push is sent as `PATCH` with `Content-Type: application/merge-patch+json` and every server payload is reconciled as a merge patch: keys the payload omits are left alone, nested objects merge, arrays and primitives overwrite, and a key set to `null` is removed.
- **Breaking:** Stop resolving direct `@store` and `#json-id` references in config values. Config directive values are literal text. `params` and `body` accept an inline JSON object; every other key takes its value as written.
- **Breaking:** Rename the store destination lifecycle events: `rz:store:sync` becomes `rz:store:patch`, along with `:before`, `:skipped`, and `:rollback`.
- **Breaking:** Pass the set of edited root keys to `app.stores.onEdit(name, callback)` callbacks, which previously received no arguments.
- **Breaking:** Always roll a store back when a push fails; `rollback-on-error` and the `rollbackOnError` option are removed. A push that fails while the user has kept editing, or whose data already matches the last-good baseline, still leaves state alone.
- **Breaking:** Require the `data-` prefix on every directive attribute; e.g. `rz-on` becomes `data-rz-on`.
- Merge programmatic headers with declarative ones per key instead of replacing them wholesale.
- Fire the same events with the same detail when a fetch response is deposited into a store as when a push or pull writes to it, including `payload` and `response`.

### Removed

- **Breaking:** Remove the `target` and `swap` fetch options, and stop `ctx.fetch` from targeting the scope host. `triggerEl` can be set to route a response through that element's `rz-target`, or place HTML manually with the exported `swap`.
- **Breaking:** Remove store context aliasing for scopes. `rz-scope="@store"` no longer aliases store data. Reference stores directly from directives instead.
- **Breaking:** Remove `rz-fetch-headers`, `rz-push-headers`, and `rz-pull-headers`. Use `rz-headers` to set headers declaratively.
- **Breaking:** Remove the `rz-url` directive. A fetch takes its URL from `rz-fetch` (`click: /path`) or a native `href`, `action`, or `formaction`; a store takes its endpoint from `rz-resource`.
- **Breaking:** Remove `@store` references as URLs. A dynamic endpoint belongs in an interceptor or a programmatic call.
- **Breaking:** Remove `pullMethod` from store config. A pull carries no body, so it is always `GET`.
- **Breaking:** Remove `push-method` and `SyncPolicy.pushMethod`. A push is always `PATCH`.
- **Breaking:** Remove `method` from the options bag of `app.stores.push()` and `.pull()`.
- **Breaking:** Remove the `url` and `skip-interceptors` keys from the fetch config directive; `skipInterceptors` remains available programmatically.
- **Breaking:** Remove declarative transport config for stores. A store element takes its endpoint (`rz-resource`) and `rz-headers`, nothing more. `timeout`, `params`, `credentials`, `abort-key`, `keepalive`, `redirect`, `cache`, and `skip-interceptors` remain available programmatically through `app.stores.config()` and request interceptors.
- **Breaking:** Remove `mode`, `referrer`, `referrer-policy`, `integrity`, and `priority` keys from `rz-fetch-init`. They remain available programmatically and through a request interceptor.
- **Breaking:** Remove the patch action everywhere it could be set: the store's request config, the `action` option on `push()` / `pull()` / `deposit()`, and the `action` field on every `rz:store:patch:*` event detail. Reconciliation is always a merge.
- **Breaking:** Remove the `reason` field from the `rz:store:patch:rollback` event detail. It only ever held `'push-error'`, which the event name and the accompanying `error` already convey.

### Fixed

- Apply only the newest push or pull to a store. Two overlapping requests could previously write to the store in arrival order, letting a slow earlier response overwrite a newer one (or roll back to a stale snapshot on failure).
- Take `reset()` and rollback snapshots from the store's data rather than the incoming payload. A partial payload became the restore target, so a later `reset()` or a failed push restored a partial store.
- Clear a store's dirty flag when an edit is reverted.

## [0.12.0] - 2026-08-13

### Added

- Add `development` and `production` export conditions, so bundlers that set them (Vite, webpack) resolve to the development build while developing and the minified one when building.
- Add a `rousejs/dev` subpath that resolves to the development build.
- Add the `indicator` option to the `rz-request` family. Accepts a CSS selector for elements to receive the `rouse-request` class for the duration of the request. Defaults to the triggering element; `indicator: null` suppresses the class.

### Changed

- **Breaking:** Resolve `rousejs` to the minified build by default instead of the development build, which was shipping diagnostics to production. Use `rousejs/dev` for diagnostics in tools that don't set the `development` condition.
- **Breaking:** Rename the in-flight class from `rz-loading` to `rouse-request`.
- **Breaking:** Rename `rz:store:sync:conflict` to `rz:store:sync:skipped` and drop its `reason` field.
- **Breaking:** Reference store status via the `::` namespace operator. `@cart::status.loading` replaces `@cart.__status.loading`, and `__status` is no longer a property of the store data proxy.
- **Breaking:** Rename trigger sources that shadowed native DOM events:
  - `load` -> `page-loaded`
  - `online` -> `network-online`
  - `offline` -> `network-offline`
- **Breaking:** Stop suppressing native anchor and form navigation for listeners attached programmatically with `app.on`/`ctx.on`.
- **Breaking:** Separate modifiers from the event with `|` instead of `.` (e.g., `click|debounce.once`). Modifiers remain dot-separated.
- **Breaking:** Write the optional wait for debounce and throttle modifiers using a dash; `click|debounce-300ms` replaces `click|debounce.300ms`.
- **Breaking:** Prefix key modifiers with `key-`, matching any `KeyboardEvent.key` value (e.g., `keyup|key-arrowup`, `keydown|ctrl.key-escape`). Replaces a fixed token list, so keys no longer need to be registered to be usable.
- **Breaking:** Pass trigger modifiers to `app.on`/`ctx.on` as an options object: `app.on('click', onClick, { debounce: 300, once: true })`.
- **Breaking:** Accept multiple events for `app.on`/`ctx.on` as an array rather than a whitespace-separated string: `app.on(['page-visible', 'network-online'], sync)`.
- **Breaking:** Move the `AbortSignal` argument of `app.on`/`ctx.on` into the options object as `signal`, matching `addEventListener`.
- Allow bare number timing modifiers that resolve to milliseconds (e.g., `interval|300`).
- Update `interact` to listen on `pointerover` and `focusin` rather than `mouseover`, `focusin`, and `touchstart`.
- Accept an object with a `handleEvent` method as the listener for `app.on`/`ctx.on`, matching `addEventListener`.

### Removed

- **Breaking:** Remove the automatic `aria-busy="true"` on the triggering element. Apply it from an `rz:fetch:start`/`:end` listener pair instead.
- **Breaking:** Remove `readOnly` and `nonReactive`.
- **Breaking:** Remove `retry`/`retryDelay` and declarative `retry`/`retry-delay` from `rz-request`. Use conditional triggers (`rz-pull="page-visible: @users"`) or handle retries in an `rz:fetch:error` listener. `timeout` is unaffected.
- **Breaking:** Remove the HTTP-method aliases on `app.fetch` and `ctx.fetch`. Pass the method in options: `fetch(url, { method: 'POST' })`.
- **Breaking:** Remove the `edges` timing modifier. Write `leading.trailing`, which is now equivalent.

### Fixed

- Fix the `once` modifier being ignored by trigger sources that don't self-terminate: `interval`, `network-online`, `network-offline`, `page-visible`, and `page-hidden`.
- Stop `app.fetch` and `ctx.fetch` from defining `triggerEl` by default. Only `rz-fetch` sets it automatically, naming the element hosting the directive.
- Fix `leading` and `trailing` modifiers overwriting each other. The two edges are now independent.

## [0.11.0] - 2026-07-27

### Added

- Add new key modifiers: `home`, `end`, `pageup`, `pagedown`, `insert`, `f1`–`f12`, and `escape` as an alias of `esc`.
- Add `rz:push:*` and `rz:pull:*` request-lifecycle events, fired from the trigger element and mirroring `rz:fetch:*`.
- Consume the `Rouse-Trigger` response header on `rz-push`/`rz-pull` responses, dispatching the named event from the trigger element.
- Add loading affordances (`rz-loading` class, `aria-busy="true"`) to the trigger element for the duration of a push/pull.
- Make `rz:store:sync:before` cancelable with a mutable `payload` on all paths (push, pull, and fetch `@store` deposits); listeners can reassign or mutate `detail.payload` before reconciliation.
- Add the `app.on()` listener method that defaults to `app.root` and auto-removes on `app.destroy()`.

### Changed

- **Breaking:** Allow headers with empty values instead of removing them (e.g., `rz-headers="Rouse-Request: ''"`). Use `null` for the value to remove a header.
- **Breaking:** Require an explicit value per header in the `rz-headers` family..
- **Breaking:** `rz:store:sync` events now report `operation: 'fetch'` for `rz-target="@store"` JSON deposits (previously `'pull'`).
- **Breaking:** `rz-target="@store"` deposits now update the store's `__status.lastSync`.

### Fixed

- Fix system modifier keys (e.g., `.alt`) incorrectly matching as regular keys in combos.
- Fix bare triggers (e.g., `keydown` with no key modifiers) not firing while a modifier key was held.
- Fix `.once` modifier bug that prevented events with multiple modifiers from firing.
- Fix `rz-fetch` on forms ignoring a submit button's `formaction` when no other URL source was set.
- Warn and skip on a trailing colon in directive values (e.g., `rz-headers="Key: "`) instead of corrupting the key.
- Fix the array `at()` method returning stale values after a reordering mutation (e.g., `unshift`, `splice`).
- Prevent a JSON array or primitive routed to a store via `rz-target="@store"` from corrupting store state. Non-object payloads are now rejected with a warning.
- Fire the `rz:scope:destroy` lifecycle event after `rz:scope:disconnect`.

### Removed

- **Breaking:** Remove `trigger` and `effectScope` from public exports.
- **Breaking:** Remove `rz:store:sync:error`; a failed sync is now reported on the request axis by `rz:push:error`/`rz:pull:error`.
- **Breaking:** Remove the `dispatchEvents` request option (and its `dispatch-events` declarative key).
- **Breaking:** Remove the importable `on` helper. Use `app.on`/`ctx.on`.
- **Breaking:** Remove `dispatch` and `swap` from the scope context. Use importable `dispatch`/`swap`, which take an explicit target.

## [0.10.0] - 2026-07-08

### Added

- Add `rz-render` directive for rendering `<template>` elements. Reconciliation is keyed (positional by default), so instances are reused and reordered rather than rebuilt. Behavior is determined by the resolved value:
  - **Boolean:** renders the contents once, or not at all.
  - **Number:** renders them that many times.
  - **Object:** renders once, with the object as the item.
  - **Array:** renders one instance per element.
- Expose the current render item to a template via the `%` prefix (e.g. `rz-text="%name"`).
- Add `rz-key` directive for explicit, stable reconciliation keys for render items (e.g. `rz-key="id"` or `rz-key="user.id"`).
- Add `createKey()` utility for assigning stable identity to client-created items (pairs with `rz-key`).
- Expose the render loop context to store and scope methods via `HandlerCtx.render`.
- Add per-item teleport via a `renderTarget` property to place a rendered instance anywhere within the app root boundary.
- Add `RenderHandlerCtx` type for handlers bound inside an `rz-render` instance.
- Add server-driven error-response routing. When an error response (4xx/5xx) carries a `Rouse-Target` header, its body is routed to the named element (HTML swapped) or store (JSON).
- Add HTTP-method aliases on programmatic fetch; e.g., `app.fetch.post(url)`.
- Add `readOnly` to the public exports for creating immutable views of reactive data.

### Changed

- **Breaking:** Rename the store sync operations `save`/`refresh` to `push`/`pull`; directive names, methods, and properties updated accordingly (e.g., `rz-save` renamed `rz-push`).
- **Breaking:** Require explicit triggers for `rz-fetch`, `rz-push`, `rz-pull`, and `rz-on`.
- **Breaking:** Stop parsing an HTTP method from `rz-url` values; method can be configured using `rz-push-request` and `rz-pull-request` (e.g., `rz-push-request="method: PUT"`).
- **Breaking:** Rename the `ScopeFn` type to `ScopeSetup`.
- **Breaking:** Rename `data` to `params` in `ScopeCtx` and `HandlerCtx`.
- Strip `[Rouse]` console warnings and errors from the minified build; standard build provides full diagnostics for development.
- `rz:fetch:error` now carries the full `RouseResponse` (with `error` populated), matching `rz:fetch:success`.
- Expose the parsed error body to the `error` interceptor via `RequestError.body`.

### Fixed

- Fix broken trailing edge option for the `throttle` event modifier.
- Prevent `rz-model` from silently creating missing fields.
- Fix URL construction so protocol-relative URLs (`//`) are not treated as absolute.

### Removed

- **Breaking:** Remove `rz-error` directive. Handle error responses with the new server-driven error response routing, an `error` interceptor, or by listening to the `rz:fetch:error` event.
- **Breaking:** Remove `__actions` facade from `StoreManager`.
- **Breaking:** Remove server-driven store `JSON.__meta` processing.
- **Breaking:** Remove `defineScope()` type inference function.

## [0.9.0] - 2026-06-20

### Added

- Enable `rz-text`, `rz-html`, and `rz-attr` to invoke functions with a resolved payload, using the same data injection protocol as `rz-on` and `rz-scope`. Functions receive a `HandlerCtx` where `e` is a synthetic `CustomEvent` typed as `rz:${slug}`.
- Add `rz-prop` directive for assigning values to element properties.
- Add `rz-class` and `rz-style` directives using conditional class/style binding with a `[tokens]: [condition]` grammar plus a single-key fallback for parity with `rz-attr`.

### Changed

- **Breaking:** Rename `ActionCtx` to `HandlerCtx` to reflect that the same context shape is now used for both event handlers (`rz-on`) and one-way binding formatters (`rz-text`, `rz-html`, `rz-attr`).
- **Breaking:** Rename `defineController` to `defineScope`, `ControllerCtx` to `ScopeCtx`, and `ControllerFn` to `ScopeFn`.
- **Breaking:** Rename `rz-bind` directive to `rz-attr`.
- **Breaking:** Rename `insert()` to `swap()`.
- **Breaking:** Rename `rz:dom:update` lifecyle events to `rz:dom:swap`.
- **Breaking:** Rename `scope` to `host` and `root` to `appRoot` in `ScopeCtx`.
- **Breaking:** Rename `props` to `data` in `ScopeCtx` and `HandlerCtx`.
- **Breaking:** Make `HandlerCtx.data` required (now defaulting to `{}` when a data payload isn't provided) to allow user code to read `data.x` without optional-chaining guards.
- **Breaking:** Require explicit triggers for non-interactive elements when using `rz-on`, `rz-fetch`, `rz-save`, and  `rz-refresh`.
- Wrap store and reactive proxy getters in `computed()`, binding `this` to the proxy.
- Pass the state-literal type through `app.store()` and `StoreManager.create()` as a generic parameter to ensure `this` inside object-literal getters resolves to the store shape.
- Allow passing data slices when using JSON-script (`#`) data payloads (e.g., `rz-html="displayItems#inventory.items"`).
- Render absent paths as a valid empty state for one-way bindings (`rz-text`, `rz-html`, `rz-attr`), consistent with a key that holds `undefined`.
- Extend `rz-model` with trigger-subject grammar and custom-element support.

### Fixed

- Prevent store getters from firing during snapshot creation which froze derived values.
- Prevent methods in stores from being deleted on `reset()` and `update()`.

### Removed

- **Breaking:** Remove URL params option for injecting data payloads.
- **Breaking:** Remove `rz-validate` directive and form validation engine.
- **Breaking:** Remove the `dom` synthetic event; use `ready` (app-ready, which already implies DOM-ready) or `load` (waits for all assets).

## [0.8.0] - 2026-05-25

### Added

- Add `rollbackOnError` option for store saves to enable auto-reverting local state on save failure.
- Add support for `Rouse-Push-Url` and `Rouse-Replace-Url` response headers to allow server-side browser address bar updates after fragment fetches.
- Add native redirect detection to handle server redirects (e.g., expired sessions routing to `/login`) by redirecting the browser instead of injecting the response into the page fragment.
- Add security block for cross-origin redirects, surfacing them as catchable errors.

### Changed

- **Breaking:** Rename `rz-request` and `rz-headers` variants to `rz-{save,fetch,refresh}-request` and `rz-{save,fetch,refresh}-headers`.
- **Breaking:** Rename `app.register()` to `app.controller()`.
- **Breaking:** Rename `controller()` to `defineController()`.
- **Breaking:** Flatten and simplify app config:
  - Move `network.baseUrl` to `baseUrl`.
  - Move `network.fetch.headers` to `headers`.
  - Move `network.fetch.credentials` to `credentials`.
  - Move `ui.wakeStrategy` to `wake`.
  - Remove `timing.*`, `ui.errorClass`, `ui.loadingClass`, and `network.fetch.mode`.
- **Breaking:** Clean up and rename synthetic events:
  - Rename `mutate` to `edit`.
  - Rename `interaction` to `interact`.
  - Remove `back` event.
- Enable bound directives (`rz-bind`, `rz-html`, `rz-model`, `rz-on`, `rz-text`) to live outside a local controller scope (`rz-scope`). They will now mount to the global scope and resolve against reactive stores (`@store`).
- Convert network interceptors from a static, single-function configuration model (`app.config.network.interceptors`) to a dynamic, composable registry (`app.interceptor()`).
- Type-narrow `dispatch()` and `on()` against a new `LifecycleEventMap`. Listener callbacks and dispatch sites now receive (and check) the correct `event.detail` shape for every `rz:*` event.

### Fixed

- Fix `rz-save="edit"` firing on framework-driven store writes. The `edit` trigger now fires only on user edits to store data.
- Clear `status.dirty` flags on `app.stores.update()` and `app.stores.reset()`.

## [0.7.0] - 2026-05-20

### Added

- Support server-driven flow control via `Rouse-Target`, `Rouse-Trigger`, and `Rouse-Redirect` headers allowing backends to dynamically override routing, emit DOM events, or force redirects.
- Add `rz-headers` directive to simplify configuration of custom request headers.
- Add per-action variants of `rz-request` and `rz-headers` (`rz-request-{save,fetch,refresh}` and `rz-headers-{save,fetch,refresh}`) to allow granular configuration of each operation type.
- Add `rz-error` directive for handling HTML and JSON error routing.
- Add `rz-validate` directive for granular field-level error feedback.
- Implement form validation engine that maps JSON errors to UI inputs, including automatic error text injection, ARIA attributes, and state clearing on interaction.
- Add `rz:store:sync:before`, `rz:store:sync`, `rz:store:sync:conflict`, and `rz:store:sync:error` lifecycle events.
- Add `retryDelay` configuration (supporting numbers or functions) to replace implicit exponential backoff.
- Add `back`, `intersect`, `interaction`, `idle`, `timeout`, `media`, `dom`, `load`, and `ready` synthetic events for use in directives and programmatic `on` utility.
- Add `rz-url` directive to configure request URLs on any element, with automatic fallback to `href` or `action`.
- Add `app.stores.elementFor(name)` accessor to retrieve the source `<script rz-store>` element for a registered store.
- Add case-insensitive HTTP method shorthand for `rz-url` and `rz-fetch`. Supports `[METHOD] [URL]` syntax with automatic fallbacks to `action` or `href`.
- Add inline patch action shorthand (`replace`, `merge`) for `rz-save` and `rz-refresh` to override store-level defaults.
- Support nested-path refresh (e.g., `rz-refresh="@store.field"`) to allow targeted slice updates.
- Add inferred default triggers across all network directives and `rz-on`: `submit` for forms, `change` for inputs, and `click` for other elements.

### Changed

- **Breaking:** Rename lifecycle events:
  - `rz:fetch:insert:before` to `rz:dom:update:before`.
  - `rz:fetch:insert` to `rz:dom:update`.
- **Breaking:** Rename `retries` configuration option to `retry`.
- **Breaking:** Rename `poll` synthetic event to `interval`.
- **Breaking:** Replace `reconnect` synthetic event with `online` and `offline`.
- **Breaking:** Replace `focus` synthetic event with `page-visible` and `page-hidden`.
- **Breaking:** Standardize `rz-on` to split multi-event triggers by whitespace instead of commas.
- **Breaking:** Unify network directive grammar (`rz-fetch`, `rz-save`, `rz-refresh`) to use the `[trigger]: [subject]` format.
- Upgrade `rz-target` to support JSON payload routing to stores (e.g., `rz-target="@user-data"`).
- Allow removal of default `Rouse-Request` header via `''` or `null` assignment to prevent CORS issues with 3rd-party APIs.
- Enable store paths that resolve to strings to be used as URL values for `rz-fetch` and `rz-url`.

### Fixed

- Fix `onError` interceptor to only fire on the final attempt.
- Apply `timeout` across the entire request lifecycle instead of resetting per retry.
- Resolve `baseUrl` correctly against `action` and `href` attributes when the API and page origins differ.
- Resolve slice-refresh dirty-flag leak by replacing `_runPatch()` with a generic `_withPatchGuard(fn)`.
- Honor `formaction` and `formmethod` attributes on `rz-fetch` form submit buttons.

### Removed

- **Breaking:** Remove `rz-trigger` directive; functionality is now handled by inline triggers in `rz-fetch`.
- **Breaking:** Remove `rz-source` directive; replaced by `rz-url` and `rz-request-*` variants.

## [0.6.0] - 2026-04-20

### Added

- Add `nonReactive()` and `readOnly()` utilities to control object reactivity and prevent accidental mutations.
- Add metadata (`__meta`) parsing for JSON payloads to handle `nonReactive` and `readOnly` instructions automatically.
- Add granular UI state tracking via `__status` property (includes `loading`, `error`, `lastSync`, and `dirty` flags).
- Add `__actions` object to store proxies to expose `save`, `refresh`, and `reset` methods for declarative use (e.g., `rz-on="click: @cart.__actions.save"`).
- Add support for `merge` operations on store data (previously only `replace` was supported).
- Introduce `ActionCtx<T, P>` generic type for event target typing.
- Implement global store context aliasing for `rz-scope`.

### Changed

- **Breaking:** Rename `el` to `scope` and `abortSignal` to `term` in controller context.
- **Breaking:** Update event actions to receive a context object `{ el, e, props }` instead of positional arguments.
- **Breaking:** Standardize on kebab-case for directive values and modifiers (e.g., `stop-immediate`, `abort-key`).
- **Breaking:** Rename `app.addStore()` to `app.store()` and return the store instance instead of the app instance.
- **Breaking:** Split `app.stores.define` into strict `create` and `update` methods.
- Refactor DOM observation to use a single app-level `MutationObserver`, significantly reducing memory overhead in deep trees.
- Make the target element argument optional for `on` and `dispatch` utilities in the controller context.
- Rename `SetupContext` generic type to `ControllerCtx`.

### Fixed

- Fix URL resolution for standalone inputs on `GET` requests to respect `baseUrl`.
- Scope DOM queries to `app.root` within `rz-insert` to prevent cross-app data leakage and ensure all DOM mutations are captured.
- Fix macOS `alt` key modifier issue that prevented some key combinations.
- Fix shallow merge bug in the global app configuration.

## [0.5.0] - 2026-04-05

### Added

- Add support for declarative timing modifiers (e.g., `.debounce`, `.throttle.500ms`, `.leading`) for `rz-on`.
- Export `debounce` and `throttle` utilities for programmatic use.
- Add `rz-trigger` directive to provide explicit event triggers with modifiers for `rz-fetch`.
- Add support for `none` value for `rz-trigger` to register fetch configuration on an element without binding DOM event listeners.
- Add synthetic `poll` event (e.g., `poll.30s`) for event-driven network directives (`rz-trigger`, `rz-refresh`).
- Expand programmatic `fetch` configuration options with new capabilities:
  - `params` for query string serialization (e.g., `ctx.fetch('/api/search', { params: { q: 'test' } })`).
  - `mutate` flag (set to `false` by default) to prevent automatic DOM insertion of HTML responses.
- Add `rz-source` directive for declarative configuration of store endpoints.
- Add `stopImmediate` event modifier to trigger `stopImmediatePropogation()`.
- Add support for `ms`, `s`, and `m` suffixes (e.g., `timeout: 10s`).
- Export `on` utility for programmatic event listening and modifier support. Available as a global import and in controller context (`ctx.on()`) where it includes automatic listener cleanup.
- Inject `abortSignal` into controllers (`ctx.abortSignal`). This signal automatically aborts when the controller disconnects, making it easy to cancel background tasks and prevent memory leaks.

### Changed

- **Breaking:** Rename `createApp()` to `rouse()` for framework initialization.
- **Breaking:** Rename `appRoot` to `root` in controller context for API consistency.
- **Breaking:** Update `rz-fetch` and `rz-autosave` syntax to use comma-separated values.
- **Breaking:** Update `rz-autosave` to accept an HTTP method and debounce override (e.g., `rz-autosave="PUT, 800ms"`).
- **Breaking:** Refactor global configuration into a domain-driven schema (`timing`, `network`, `ui`):
  - Move fetch defaults to `app.config.network.fetch` and restrict properties to `headers`, `credentials`, and `mode`.
  - Remove global `retry` and `timeout` settings; these can be configured per-request.
- Inject the controller `AbortSignal` into `ctx.fetch()` options to automatically cancel background requests when a controller disconnects.
- Update `rz-refresh` to support arbitrary event trigger and modifiers, while introducing global configuration to opt-out of default `focus` and `reconnect` behaviors.

### Removed

- **Breaking:** Remove `rz-tune` directive. Transfer network options (`retries`, `timeout`, `abortKey`) to `rz-request` and event triggers (including `poll`) to `rz-trigger`.
- **Breaking:** Remove the event bus and `rz-publish` directive.
- **Breaking:** Remove XHR fallback support; Rouse now exclusively uses the Fetch API.

## [0.4.0] - 2026-03-18

### Added

- Expose the root element of app instances in controllers via `ctx.appRoot`.
- Add lifecycle DOM events for applications and controllers:
  - **App:** `rz:app:start`, `rz:app:ready`, and `rz:app:destroy`
  - **Controllers:** `rz:controller:init`, `rz:controller:connect`, `rz:controller:disconnect`, and `rz:controller:destroy`
- Add support for declarative event modifiers in the `rz-on` directive:
  - **Event control:** `.prevent`, `.stop`, `.once`, `.passive`, `.capture`
  - **Target filtering:** `.self`, `.outside`, `.window`, `.document`, `.root`
  - **Keyboard keys:** `.enter`, `.esc`, `.space`, `.up`, `.down`, `.left`, `.right`, `.tab`, `.delete`, `.backspace`, plus any single character (e.g., `.a`, `.1`)
  - **System modifiers:** `.ctrl`, `.alt`, `.shift`, `.meta`
  - **Matching mode:** All modifiers are matched exactly by default (e.g., `.enter` fires only on bare Enter, not Shift+Enter). Use `.loose` to match when additional modifier keys are pressed.

### Changed

- **Breaking:** Rebuild `rz-publish` as a standalone event-broadcasting directive, decoupled from `rz-fetch`. This allows for native DOM event support and custom payloads independent of network requests.

### Fixed

- Prevent erroneous splitting of inline JSON in directive values by ignoring commas located within curly braces.
- Fix a bug where fetching binary files (like images or PDFs) corrupted the data by coercing the response to text.

## [0.3.0] - 2026-03-11

### Added

- Enable explicit access to global stores in HTML with the `@` prefix: `rz-model="@user-state.name"`.
- Introduce new delimiters for passing data into controllers and methods: `?` for URL params and `@` for store data.
- Support a `request` property in the app configuration to establish Fetch API defaults (e.g., `mode`, `credentials`, `headers`).
- Add the `rz-request` directive for declarative, DOM-scoped Fetch API configuration.

### Changed

- **Breaking:** Update directive parsing to require a comma and white space to separate multiple values.
- **Breaking:** Rename `rz-island` directive to `rz-scope`.
- **Breaking:** Remove the `#` delimiter for inline JSON payloads. Use the JSON object directly after the name: `rz-scope='counter{ "count": 5 }'`.
- **Breaking:** Replace `request()` with `fetch()` in programmatic API to trigger network requests while retaining lifecycle events and DOM mutations.
- Decouple `rz-fetch` execution logic into a centralized network engine to support both declarative and programmatic APIs.
- Refine fetch method resolution to follow a strict priority cascade for configuration.
- Improve fetch lifecycle events by including helpful details when dispatched.
- Refactor the network engine to use dependency injection to avoid multiple app instances overwriting each other's network configuration.
- Extract dot-notation path parsing logic into separate module.

### Fixed

- Prevent accidental JSON serialization of `DataView` and `TypedArray` types in request bodies by enhancing binary type checks.
- Prevent GET requests from including a body to avoid server-side errors.
- Warn and dispatch `rz:fetch:error` when a request is missing a URL instead of failing silently.
- Respect the native `method` attribute on `<form>` elements.

### Removed

- **Breaking:** Remove `rz-state` directive. The new `@` prefix for accessing global stores makes it redundant.
- **Breaking:** Remove top-level `headers` property from app configuration (moved to `request` object).

## [0.2.0] - 2026-03-04

### Added

- Add `rz-state` directive for declarative mapping of global store data to an island's scope. Supports multiple stores and optional namespace aliasing.
- Add support for controller-less islands. `rz-island` no longer requires a controller name, allowing reactive global state binding to HTML with zero JavaScript boilerplate.

### Changed

- **Breaking:** Rename `rz-use` directive to `rz-island`.
- **Breaking:** Rename RouseApp `store()` method to `addStore()`.
- Text and HTML bindings (`rz-text`, `rz-html`) now auto-format values: primitive arrays render comma-separated, objects and nested arrays as formatted JSON.
- Optimize dot-notation path parsing with a memory cache.
- Make dot-notation path parsing log a warning and bail out instead of overwriting primitive values.

## [0.1.1] - 2026-03-01

### Added

- Add RouseApp `destroy()` method for manual teardown of app instances (stops timers, removes listeners, unmounts controllers, and frees memory).

### Changed

- Support bulk registration via object shorthand for the `register()` method. E.g., `app.register({ Counter, Cart })`.
- Improve runtime validation for `register()` with descriptive error messages and strict type checking for setup functions.

## [0.1.0] - 2026-02-28

First pre-release of RouseJS.

### Added

- Support for multiple isolated app instances on the same page.
- Declarative HTML API for binding data and behavior to elements.
- Controllers with fine-grained activation strategies.
- Configurable data fetching with support for both HTML and JSON.
- Event bus for message routing between islands.
- Signal-based reactivity via [alien-signals](https://github.com/stackblitz/alien-signals#readme).
- Reactive proxy layer that wraps signals for ergonomic object and array state.
- Global state management with reactive stores.
- Optimistic UI updates with automatic rollbacks.
