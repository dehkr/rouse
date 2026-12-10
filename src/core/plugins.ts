/*
 * Records which plugin owns each directive, trigger, and store namespace, so core can tell
 * a name whose plugin isn't installed from an unknown one. Core lists the plugins' slugs in
 * `DIRECTIVE_SLUGS` for the same reason. The tables are only for diagnostics, so every
 * lookup sits behind `__DEV__`.
 */

import type { RouseApp } from '../app';
import type { DirectiveSlug } from './constants';

export type PluginName = 'sync' | 'sse';

/** Directives a plugin owns. `rz-close` is omitted, since it only works with `rz-sse`. */
export const PLUGIN_DIRECTIVES = new Map<DirectiveSlug, PluginName>([
  ['push', 'sync'],
  ['pull', 'sync'],
  ['sse', 'sse'],
]);

/** Store namespaces a plugin owns, such as `status` in `@cart::status`. */
export const PLUGIN_NAMESPACES = new Map<string, PluginName>([['status', 'sync']]);

/** Trigger sources a plugin owns. */
export const PLUGIN_TRIGGERS = new Map<string, PluginName>([['sse', 'sse']]);

export function hasPlugin(app: RouseApp, name: PluginName): boolean {
  return app.config.plugins.some((plugin) => plugin.name === name);
}

/** Ends a missing-plugin diagnostic, as in `rz-sse: ${needsPlugin('sse')}`. */
export function needsPlugin(name: PluginName): string {
  return `needs the ${name} plugin. Install it with rouse({ plugins: [${name}] }).`;
}
