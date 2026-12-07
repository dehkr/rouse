import { fail } from '../core/diagnostics';
import type { CoreApi } from '../plugin-api';

/** Core's shared functions, set by the first install; every app passes the same one. */
export let core: CoreApi;

/**
 * Keeps the core from the first install. A different core means the page loaded two
 * copies of the library, whose apps would mix two reactivity systems.
 */
export function setCore(api: CoreApi): void {
  if (core && core !== api) {
    fail('Plugin used with two copies of core.');
  }
  core = api;
}
