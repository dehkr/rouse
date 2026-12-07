import type { BaseRequestConfig, RequestError } from '../../types';

/**
 * Options for one store push or pull. There is no `body` or `method`: a push always
 * sends the store's data as a `PATCH` (RFC 7396 merge patch), and a pull is always a
 * `GET` with no body.
 */
export type SyncRequest = Omit<RequestInit, 'body' | 'headers' | 'method'> &
  BaseRequestConfig;

/**
 * A store's sync status. Read it with `app.stores.status(name)` in JavaScript,
 * or as `@name::status` in a directive, for example
 * `data-rz-prop="disabled: @cart::status.syncing"`. Every property updates
 * reactively, and none of them can be written from HTML.
 */
export interface StoreStatus {
  /** `'push'` or `'pull'` while that operation is in progress, `false` when idle. */
  syncing: false | 'push' | 'pull';
  /** Why the last push or pull failed, or `null`. Cleared when the next one starts. */
  error: Pick<RequestError, 'code' | 'message'> | null;
  /** When the store last took in data from the server, in milliseconds, or `0`. */
  lastSync: number;
  /** `true` when the store holds changes the server hasn't confirmed. */
  dirty: boolean;
  /** The roots whose values differ from what the server has. */
  dirtyRoots: Record<string, true>;
}

/**
 * A store's standing sync policy, applied to every push and pull. A store script seeds
 * it when it declares the store. A re-declared script replaces `url`, `headers`, and
 * every option `rz-request` sets.
 *
 * There is no `indicator`: it belongs to the trigger, not the store. A store has many
 * triggers, and a store-level indicator would silently override each one's
 * `rz-indicator`.
 */
export interface SyncPolicy extends Omit<SyncRequest, 'url' | 'indicator'> {
  /** Endpoint for push and pull. */
  url: string;
}
