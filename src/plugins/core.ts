import { fail } from '../core/diagnostics';
import type { CoreApi } from '../plugin-api';

/** Core's shared functions, set at the first install. Every app passes the same object. */
export let core: CoreApi;

/**
 * Stores the shared core functions. Fails on a second set, which means two copies of the
 * library share one plugin and would mix two reactivity systems.
 */
export function setCore(api: CoreApi): void {
  if (core && core !== api) {
    fail('Plugin used with two copies of core.');
  }
  core = api;
}
