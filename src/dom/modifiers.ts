/*
 * `key-[…]` takes any `KeyboardEvent.key` value. Using the platform's names, not an
 * allow-list, keeps the vocabulary open. Don't add an alias table; `key-[space]` is the one
 * exception. Don't let `key-` take `e.code` values. A separate `code-` modifier could add
 * that without breaking anything, and would also reach the `[ ( { " '` keys the grammar
 * can't carry.
 *
 * A system modifier requires its flag to be held and never counts as the key. Without
 * `key-`, it matches no keyboard event, though it still filters mouse events. Matching is
 * exact only when the trigger states a filter, and `loose` allows extra held modifiers.
 *
 * Trigger sources ignore filters, and only `sse` honors a listen target. Don't synthesize
 * key repeat for modifier keys, which don't repeat on macOS.
 */

import type { RouseApp } from '../app';
import type { TriggerModifiers } from '../types';

const sysModifierMap = {
  ctrl: 'ctrlKey',
  alt: 'altKey',
  shift: 'shiftKey',
  meta: 'metaKey',
} as const;

type SystemModifierKey = keyof typeof sysModifierMap;

const SYS_MODIFIERS = Object.keys(sysModifierMap) as SystemModifierKey[];
const SYS_MODIFIER_FLAGS = Object.values(sysModifierMap);

/**
 * Lowercases the `key` option for comparison with `KeyboardEvent.key`. The parser already
 * does this for markup, but `app.on` callers may write `{ key: 'ArrowUp' }`.
 */
function expectedKeys(key: TriggerModifiers['key']): string[] {
  if (key === undefined) {
    return [];
  }
  return (Array.isArray(key) ? key : [key]).map((k) => k.toLowerCase());
}

/** Resolves the `EventTarget` to attach a trigger's listener to. */
export function resolveListenerTarget(
  el: Element,
  options: TriggerModifiers,
  app: RouseApp,
): EventTarget {
  if (options.listenOn === 'window') {
    return window;
  }
  if (options.listenOn === 'document') {
    return document;
  }
  if (options.listenOn === 'root') {
    return app.root;
  }

  if (options.outside) {
    return document;
  }

  return el;
}

/**
 * Compiles trigger modifiers into a per-event predicate that filters events and applies
 * `prevent`, `stop`, and `stopImmediate` before the handler runs.
 *
 * Modifiers match exactly by default, so `key-[enter]` skips Shift+Enter. `loose` allows
 * extra modifiers. Option-derived values are computed once per listener.
 */
export function compileModifiers(
  el: Element,
  options: TriggerModifiers,
): (e: Event) => boolean {
  const expectedFlags = SYS_MODIFIERS.filter((m) => options[m]).map(
    (m) => sysModifierMap[m],
  );
  const keys = expectedKeys(options.key);

  return (e) => {
    if (options.self && e.target !== e.currentTarget) {
      return false;
    }

    // The instance check isn't redundant: `on()` casts its target, so `el` is a
    // `Window` for `on(window, 'click', fn, { outside: true })`.
    if (options.outside && el instanceof Element) {
      if (el.contains(e.target as Node)) {
        return false;
      }
    }

    if (e instanceof KeyboardEvent || e instanceof MouseEvent) {
      if (!expectedFlags.every((flag) => e[flag])) {
        return false;
      }

      const hasKeys = e instanceof KeyboardEvent && keys.length > 0;

      // A system modifier qualifies another key rather than filtering on its own. A
      // keyboard trigger without a `key` option has nothing to qualify, so it's inert.
      // A mouse event still filters on it, as in `click|ctrl`.
      if (e instanceof KeyboardEvent && expectedFlags.length > 0 && !hasKeys) {
        return false;
      }

      // Exact matching only applies when the trigger asks for specific keys or modifiers.
      // A bare trigger shouldn't be blocked by a held `shift` or `ctrl`.
      if (!options.loose && (expectedFlags.length > 0 || hasKeys)) {
        // Pressing a modifier key sets its own flag. Don't count that as an extra modifier
        // unless the trigger asked for it, or `keydown|key-[shift]` would never match. A
        // modifier's `KeyboardEvent.key` is its option name, except `Control`.
        const pressed = e instanceof KeyboardEvent ? e.key.toLowerCase() : '';
        const selfFlag =
          sysModifierMap[(pressed === 'control' ? 'ctrl' : pressed) as SystemModifierKey];

        const pressedModifiers = SYS_MODIFIER_FLAGS.filter(
          (key) => e[key] && (key !== selfFlag || expectedFlags.includes(key)),
        );

        if (pressedModifiers.length !== expectedFlags.length) {
          return false;
        }
      }

      if (e instanceof KeyboardEvent && hasKeys) {
        const pressedKey = e.key.toLowerCase();
        const pressedCode = e.code.toLowerCase();

        const isMatch = keys.some((expected) => {
          if (!expected) {
            return false;
          }
          if (pressedKey === expected) {
            return true;
          }

          // On macOS, holding Alt changes `e.key`, sometimes to a dead key, so match `e.code` too
          if (expected.length === 1) {
            if (expected === ' ') {
              return pressedCode === 'space';
            }
            return pressedCode === `key${expected}` || pressedCode === `digit${expected}`;
          }

          return false;
        });

        if (!isMatch) {
          return false;
        }
      }
    }

    if (options.prevent) {
      e.preventDefault();
    }
    if (options.stop) {
      e.stopPropagation();
    }
    if (options.stopImmediate) {
      e.stopImmediatePropagation();
    }

    return true;
  };
}
