import type { ScopeSetup } from '../types';
import { warnOnce } from './diagnostics';

/** Scope names already warned as duplicates. Dev-only. */
const warnedDuplicates = new Set<string>();

// `app.scope()` is the only way in, and it validates the setup. Calling it inside a setup
// registers again for each instance, which only the duplicate warning catches.
export class ScopeRegistry {
  #scopes = new Map<string, ScopeSetup<any>>();

  register(name: string, setup: ScopeSetup<any>) {
    if (__DEV__ && this.#scopes.has(name)) {
      warnOnce(
        warnedDuplicates,
        name,
        `Scope '${name}' is already registered. The new setup replaces it for elements scanned from now on.`,
      );
    }
    this.#scopes.set(name, setup);
  }

  get(name: string): ScopeSetup<any> | undefined {
    return this.#scopes.get(name);
  }
}
