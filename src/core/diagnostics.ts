/*
 * Gate diagnostics inside `if (__DEV__)`, along with any state only they use:
 * - dedupe latch: a module-level set passed to `warnOnce`, called only when gated
 * - count reported across functions: pass a callback that only dev builds supply
 * - value in expression position: `__DEV__ ? x : y`
 * A bare call ships its text in the min build, and an ungated latch keeps the branch that
 * reads it.
 *
 * Never gate a failure that can first occur in production. These `err` calls are bare on
 * purpose:
 * - `invokeHandler`, `runBinding`, `runCleanups`, and a scope's `setup`, `connect`, and
 *   `disconnect`
 * - the JSON parse and object check in `rz-store`
 * - the catches in `runFetch`, `runRequestLifecycle`, and `StoreSync#sendAndApply`. Each
 *   turns a throw into `INTERNAL_ERROR`, so the report is the only trace of its cause
 * - the URL catch in `StoreSync#request`, for the same reason, though it fires no events
 * - the `preparePayload` catch in `request`, since runtime data can cause it
 * - the restore and save reports in `reactivity/persist.ts`, which depend on storage state
 * - the nested app report in `dom/observer.ts`, since a move can depend on user actions
 *
 * Messages: never write `[Rouse]`. Lead with an `rz-<slug>:` label and a lowercase word
 * only when one directive is clearly the entry point. Shared internals, such as parsers,
 * `setNestedVal`, and `invokeHandler`, use plain sentences. Quote identifiers and values
 * in single quotes, write stores as `@store`, follow with the fix as an imperative, and
 * end with a period. Pass `el` after the message, then any caught error.
 *
 * Throws are control flow: never gated, never labeled, always through `fail()`, which
 * returns `never`. Payload-layer sites pass `TypeError` to mirror native `fetch()`.
 */

export function info(msg: string, ...args: any[]) {
  console.info(`[Rouse] ${msg}`, ...args);
}

export function warn(msg: string, ...args: any[]) {
  console.warn(`[Rouse] ${msg}`, ...args);
}

/**
 * Warns unless `key` is already in `seen`, then records it. Gate calls with `__DEV__`, so
 * the latch and its message stay out of the min build.
 */
export function warnOnce<K>(
  seen: {
    has(key: K): boolean;
    add(key: K): unknown;
  },
  key: K,
  msg: string,
  ...args: any[]
): void {
  if (seen.has(key)) {
    return;
  }
  seen.add(key);
  warn(msg, ...args);
}

export function err(msg: string, ...args: any[]) {
  console.error(`[Rouse] ${msg}`, ...args);
}

export function fail(
  msg: string,
  ErrorClass: typeof Error | typeof TypeError = Error,
  options?: ErrorOptions,
): never {
  throw new ErrorClass(`[Rouse] ${msg}`, options);
}
