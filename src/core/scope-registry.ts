import type { ScopeSetup } from '../types';
import { warn } from './diagnostics';

/** Scope names already warned as duplicates. Dev-only. */
const warnedDuplicates = new Set<string>();

/** Warns once per name when a scope is re-registered. Gate calls with `__DEV__`. */
function warnDuplicateOnce(name: string): void {
  if (warnedDuplicates.has(name)) {
    return;
  }
  warnedDuplicates.add(name);

  warn(
    `Scope '${name}' is already registered. The new setup replaces it for elements scanned from now on.`,
  );
}

// `app.scope()` is the only way in, and it validates the setup. Calling it inside a setup
// registers again for each instance, which only the duplicate warning catches.
export class ScopeRegistry {
  private scopes = new Map<string, ScopeSetup<any>>();

  register(name: string, setup: ScopeSetup<any>) {
    if (__DEV__ && this.scopes.has(name)) {
      warnDuplicateOnce(name);
    }
    this.scopes.set(name, setup);
  }

  get(name: string): ScopeSetup<any> | undefined {
    return this.scopes.get(name);
  }
}
