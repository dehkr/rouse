/*
 * Core's bound and standalone directives, in the order they bind and mount. The two
 * structural ones aren't listed: `rz-store` is in `rz-store.ts` here, and `rz-scope` in
 * `dom/scope.ts`. A directive gets its own `rz-<slug>.ts` when it has logic beyond one
 * helper call. Otherwise it goes in a shared module named for what its directives do,
 * such as `writers.ts`. Keep `as const satisfies …Directive` on a directive literal, or
 * the slug widens to `string`.
 *
 * To add a directive, put its slug in the right group of `DIRECTIVE_SLUGS`, then follow
 * that group's step:
 *
 * - Bound, when it binds scope state per segment: an entry in `BOUND_DIRECTIVES`.
 * - Standalone, when it acts on triggers whether or not a scope is awake: an entry in
 *   `STANDALONE_DIRECTIVES`, or `app._addStandaloneDirective` in a plugin's `install`.
 *   A plugin-owned slug also goes in `PLUGIN_DIRECTIVES` (`core/plugins.ts`).
 * - Config, when it only configures other behavior: a `read<Slug>` function in the module
 *   that reads it, with no registration.
 * - Structural, like `rz-store` and `rz-scope`: new ones aren't expected. One would need
 *   its own fixed step in `dom/observer.ts`.
 *
 * Plugins can add only standalone directives. The binder's removal walk runs on detached
 * nodes with no app, so the bound selector can't vary per app.
 */

import type { BoundDirective, StandaloneDirective } from '../types';
import { rzFetch } from './rz-fetch';
import { rzModel } from './rz-model';
import { rzOn } from './rz-on';
import { rzRender } from './rz-render';
import { rzAttr, rzClass, rzHtml, rzProp, rzStyle, rzText } from './writers';

/**
 * Core's bound directives, in bind order. On one element, `rz-model` binds before
 * `rz-on`, so an `input` handler runs after `rz-model` writes the value.
 */
export const BOUND_DIRECTIVES: readonly BoundDirective[] = [
  rzAttr,
  rzClass,
  rzHtml,
  rzModel,
  rzOn,
  rzProp,
  rzRender,
  rzStyle,
  rzText,
];

/** Core's standalone directives, added to each app at creation, in mount order. */
export const STANDALONE_DIRECTIVES: readonly StandaloneDirective[] = [rzFetch];
