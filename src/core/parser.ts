/*
 * The trigger grammar is HTML-only, and this is the only module that sees a token.
 * `parseTriggers` resolves each trigger into a `TriggerDef`: the event, its raw
 * argument, and a `TriggerModifiers` object, which is what everything downstream reads.
 *
 * `name-[argument]` is the only way to bind a value. The `-[` digraph keeps a hyphenated
 * name whole without matching a vocabulary first. There's no argument list; a comma
 * inside brackets is data. A trigger's argument stays raw on `TriggerDef.arg`, resolved
 * by its source's `fromArg` at dispatch, never among the modifiers.
 *
 * Triggers are explicit on the network directives and `rz-on`. A colon-less value is
 * triggers only, with no subject, default trigger, or argument inferred. Only `rz-model`
 * resolves a trigger, from its element, which decides when its value changes. Don't add
 * a shared default-trigger table.
 *
 * A directive with its own subject vocabulary gets a `parseXSubject` here: split on the
 * first whitespace, vocabulary token first, typed result. Nothing detects subjects.
 */
import type {
  DirectiveSlug,
  TriggerDef,
  TriggerModifiers,
  TriggerSubjectPair,
} from '../types';
import {
  type HttpMethod,
  isFlagModifier,
  isHttpMethod,
  isListenTarget,
  KEY_BLOCKLIST,
  STORE_PREFIX,
} from './constants';
import { warn } from './diagnostics';

type ParsedDirectiveValue = Array<[string, string | null]>;

/** Tests whether the character at `i` in `text` is a delimiter. */
type Delimiter = (text: string, i: number) => boolean;

// Index-aligned: `CLOSERS[n]` closes `OPENERS[n]`
const OPENERS = '([{';
const CLOSERS = ')]}';

const isSpaceAt: Delimiter = (text, i) => /\s/.test(text.charAt(i));
const charIs =
  (char: string): Delimiter =>
  (text, i) =>
    text[i] === char;

// A comma at the end separates too, so a trailing comma is an empty last pair
const commaSpace: Delimiter = (text, i) =>
  text[i] === ',' && (i + 1 === text.length || isSpaceAt(text, i + 1));
const colonSpace: Delimiter = (text, i) => text[i] === ':' && isSpaceAt(text, i + 1);

/**
 * Splits a directive value into `[key, value]` pairs. Pairs are separated by ', '
 * (comma + whitespace); within a pair, the first ': ' separates key from value.
 * A bare key parses with a `null` value; a trailing colon warns and skips the
 * segment. Quotes and bracket boundaries are respected throughout.
 *
 * When a pair has a `null` value, the consumer decides how to read the bare key.
 * It could be treated as a flag, or as the meaningful value itself (as in the
 * `rz-place` selector example here).
 *
 * @example
 * parseDirectiveValue('beforeend: #item-list, #log > div.output');
 * // [
 * //   ['beforeend', '#item-list'],
 * //   ['#log > div.output', null],
 * // ]
 */
export function parseDirectiveValue(
  value: string | null | undefined,
): ParsedDirectiveValue {
  const text = value?.trim();
  if (!text) {
    return [];
  }

  if (__DEV__) {
    warnUnbalanced(text);
  }

  return split(text, commaSpace).flatMap(parsePair);
}

/**
 * Parses one segment into a `[key, value]` pair, splitting on the first colon +
 * whitespace. A bare key pairs with `null`. A trailing colon warns and yields nothing.
 */
function parsePair(segment: string): ParsedDirectiveValue {
  const trimmed = segment.trim();
  const [rawKey = '', rawValue] = split(trimmed, colonSpace, 1);

  // A trailing ':' most likely means a value was inadvertently left out
  if (rawValue === undefined && trimmed.endsWith(':')) {
    if (__DEV__) {
      warn(`Ignoring '${trimmed}': trailing colon has no value.`);
    }
    return [];
  }

  const key = stripQuotes(rawKey.trim());
  return key ? [[key, rawValue === undefined ? null : stripQuotes(rawValue.trim())]] : [];
}

/**
 * Splits a directive value into trigger/subject pairs. Comma-separated groups
 * pair space-separated triggers with one shared subject after the colon. A group
 * with no colon yields a `null` subject, leaving the directive to resolve the
 * URL/target from the element.
 *
 * @example
 * parseTriggerSubjectPairs('input|debounce change: /api/users');
 * // [
 * //   {
 * //     trigger: { event: 'input', options: { debounce: true } },
 * //     subject: '/api/users',
 * //   },
 * //   {
 * //     trigger: { event: 'change', options: {} },
 * //     subject: '/api/users',
 * //   },
 * // ]
 */
export function parseTriggerSubjectPairs(
  value: string | null | undefined,
): TriggerSubjectPair[] {
  return parseDirectiveValue(value).flatMap(([keyStr, subjectStr]) => {
    const subject = subjectStr || null;
    return parseTriggers(keyStr).map((trigger) => ({ trigger, subject }));
  });
}

/**
 * Splits a `name-[argument]` token into its name and trimmed argument, or
 * `null` when the token carries no argument.
 */
function parseArgToken(token: string): [name: string, arg: string] | null {
  if (!token.endsWith(']')) {
    return null;
  }

  const open = token.indexOf('-[');
  return open > 0 ? [token.slice(0, open), token.slice(open + 2, -1).trim()] : null;
}

/**
 * Resolves dot-separated modifier tokens into `TriggerModifiers`. A bare token is a
 * flag (`once`) or a listener target (`window`); a `name-[argument]` token binds
 * a value to that modifier (`debounce-[300ms]`, `key-[enter]`).
 */
function normalizeModifiers(tokens: string[], trigger: string): TriggerModifiers {
  const options: TriggerModifiers = {};
  const keys: string[] = [];

  for (const token of tokens) {
    const argToken = parseArgToken(token);

    if (argToken) {
      const [name, arg] = argToken;

      if (!arg) {
        if (__DEV__) {
          warn(`Empty argument on modifier '${name}' in trigger '${trigger}'.`);
        }
        continue;
      }

      if (name === 'key') {
        const key = arg.toLowerCase();
        keys.push(key === 'space' ? ' ' : key);
      } else if (name === 'debounce' || name === 'throttle') {
        options[name] = arg;
      } else {
        if (__DEV__) {
          warn(`Unknown modifier '${name}' in trigger '${trigger}'.`);
        }
      }

      continue;
    }

    if (isFlagModifier(token)) {
      options[token === 'stop-immediate' ? 'stopImmediate' : token] = true;
    } else if (isListenTarget(token)) {
      options.listenOn = token;
    } else if (token === 'debounce' || token === 'throttle') {
      options[token] = true;
    } else {
      if (__DEV__) {
        warn(`Unknown modifier '${token}' in trigger '${trigger}'.`);
      }
    }
  }

  if (keys.length > 0) {
    options.key = keys;
  }

  return options;
}

/**
 * Parses a raw trigger string into trigger definitions, splitting on whitespace
 * outside quotes and boundaries. Top-level commas are rejected; multi-trigger
 * values are space-separated.
 *
 * @example
 * parseTriggers('click|throttle-[300ms] mouseenter|once mouseleave');
 * // [
 * //   { event: 'click', options: { throttle: '300ms' } },
 * //   { event: 'mouseenter', options: { once: true } },
 * //   { event: 'mouseleave', options: {} },
 * // ]
 */
export function parseTriggers(value: string | null | undefined): TriggerDef[] {
  const raw = value?.trim();
  if (!raw) {
    return [];
  }

  if (__DEV__) {
    warnUnbalanced(raw);
  }

  // A comma inside a bracketed argument is data, not a separator: `key-[,]`
  let hasComma = false;
  const triggers = split(raw, (text, i) => {
    if (text[i] === ',') {
      hasComma = true;
      return true;
    }
    return isSpaceAt(text, i);
  });

  if (hasComma) {
    if (__DEV__) {
      warn(`Separate multi-trigger values by spaces, not commas: '${raw}'.`);
    }
    return [];
  }

  const parsed: TriggerDef[] = [];

  // A single '|' separates the event from its modifiers, which are then dot-separated.
  // Both splits ignore delimiters inside quotes or boundaries.
  for (const trigger of triggers) {
    if (!trigger) {
      continue;
    }

    const [event = '', modifierGroup, ...extraGroups] = split(trigger, charIs('|'));

    if (!event || modifierGroup === '' || extraGroups.length > 0) {
      if (__DEV__) {
        warn(
          `Malformed trigger: '${trigger}'. Use a single '|' after the event, followed by dot-separated modifiers.`,
        );
      }
      continue;
    }

    const modifiers = modifierGroup
      ? split(modifierGroup, charIs('.')).filter(Boolean)
      : [];

    // A trigger argument (`timeout-[5s]`) stays raw; its source resolves it at dispatch
    const argToken = parseArgToken(event);
    const def: TriggerDef = {
      event: argToken ? argToken[0] : event,
      options: normalizeModifiers(modifiers, trigger),
    };

    if (argToken) {
      def.arg = argToken[1];
    }

    parsed.push(def);
  }

  return parsed;
}

/**
 * Parses a fetch subject string into an optional HTTP method and/or a URL.
 * The method is matched by vocabulary. Either may be omitted (a missing URL
 * is resolved from the element).
 *
 * @example
 * parseFetchSubject('POST /api/users'); // { method: 'POST', url: '/api/users' }
 * parseFetchSubject('/api/users');      // { url: '/api/users' }
 * parseFetchSubject('DELETE');          // { method: 'DELETE' }
 */
export function parseFetchSubject(subject: string): {
  method?: HttpMethod;
  url?: string;
} {
  const ws = subject.search(/\s/);
  const head = ws === -1 ? subject : subject.slice(0, ws);

  // A leading HTTP method is split off. The rest is the URL. If a leading
  // HTTP method isn't detected, treat the entire string as the URL.
  if (isHttpMethod(head)) {
    return {
      method: head.toUpperCase() as HttpMethod,
      url: ws === -1 ? undefined : subject.slice(ws + 1).trim(),
    };
  }

  return { url: subject };
}

/**
 * Splits an `rz-store` value into the store name and its optional sync endpoint.
 * Returns `null` when no name is present.
 *
 * @example
 * parseStoreValue('user: /api/user'); // { name: 'user', url: '/api/user' }
 * parseStoreValue('user');            // { name: 'user', url: null }
 */
export function parseStoreValue(
  value: string | null | undefined,
): { name: string; url: string | null } | null {
  const pairs = parseDirectiveValue(value);
  const [first] = pairs;

  if (!first) {
    return null;
  }

  const [name, url] = first;

  if (__DEV__ && pairs.length > 1) {
    warn(`rz-store: only one store can be initialized per element. Using '${name}'.`);
  }

  return { name, url: url || null };
}

/**
 * Parses a prefixed data-source path into the source it names, the `::`
 * namespace it addresses (if any), and the nested dot-path into whichever of
 * the two.
 *
 * @example
 * parseDataSourcePath('@cart.items.total');
 * // { source: 'cart', namespace: null, nestedPath: 'items.total' }
 *
 * parseDataSourcePath('@cart::status.syncing');
 * // { source: 'cart', namespace: 'status', nestedPath: 'syncing' }
 */
export function parseDataSourcePath(value: string): {
  source: string;
  namespace: string | null;
  nestedPath: string;
} {
  const path = value.slice(1);

  // `parsePair` splits a `key: value` pair only on a colon followed by
  // whitespace, so `::` is safe as a namespace operator.
  const nsIndex = path.indexOf('::');

  if (nsIndex !== -1) {
    const rest = path.slice(nsIndex + 2);
    const dot = rest.indexOf('.');
    return {
      source: path.slice(0, nsIndex),
      namespace: dot === -1 ? rest : rest.slice(0, dot),
      nestedPath: dot === -1 ? '' : rest.slice(dot + 1),
    };
  }

  const dotIndex = path.indexOf('.');

  if (dotIndex === -1) {
    return { source: path, namespace: null, nestedPath: '' };
  }

  return {
    source: path.slice(0, dotIndex),
    namespace: null,
    nestedPath: path.slice(dotIndex + 1),
  };
}

/**
 * Parses a store reference at a site where only store data is valid. Warns and
 * returns `null` when the reference names a namespace (`@cart::status`). The
 * rejection runs in every build, so never gate a call site with `__DEV__`.
 */
export function parseStoreRef(
  ref: string,
  slug?: DirectiveSlug,
): { source: string; nestedPath: string } | null {
  const { source, namespace, nestedPath } = parseDataSourcePath(ref);

  if (namespace) {
    if (__DEV__) {
      warn(
        `${slug ? `rz-${slug}: ` : ''}'${ref}' references the '${namespace}' namespace. Use '@${source}' to reference store data.`,
      );
    }
    return null;
  }

  return { source, nestedPath };
}

/**
 * Resolves a reference to a whole store (`@cart`) into the store's name. Warns and
 * returns `null` when `ref` isn't a store reference, names a namespace, or names a
 * path. A server changes one field by nesting it in its payload, so a whole store is
 * always enough. Don't accept a path.
 *
 * @param label - Leads the warnings in place of `rz-<slug>`, for a response header.
 */
export function parseStoreName(
  ref: string,
  slug: DirectiveSlug,
  el: Element,
  label?: string,
): string | null {
  const parsed = ref.startsWith(STORE_PREFIX) ? parseStoreRef(ref, slug) : undefined;
  // A namespace, which `parseStoreRef` already warned about
  if (parsed === null) {
    return null;
  }

  const lead = __DEV__ ? (label ?? `rz-${slug}`) : '';

  if (!parsed?.source) {
    if (__DEV__) {
      warn(`${lead}: '${ref}' isn't a store reference. Use '@name'.`, el);
    }
    return null;
  }

  if (parsed.nestedPath) {
    if (__DEV__) {
      warn(
        `${lead}: '${ref}' names a path. Use the whole store, '@${parsed.source}'.`,
        el,
      );
    }
    return null;
  }

  return parsed.source;
}

/**
 * Parses a CSS declaration string into `[property, value]` pairs.
 *
 * @example
 * parseDeclarations('color: red; margin: 0 auto');
 * // [
 * //   ['color', 'red'],
 * //   ['margin', '0 auto'],
 * // ]
 */
export function parseDeclarations(decl: string): Array<[string, string]> {
  return split(decl, charIs(';'))
    .map((d) => {
      const [prop = '', value = ''] = split(d, charIs(':'), 1);
      return [prop.trim(), value.trim()] as [string, string];
    })
    .filter(([prop]) => prop);
}

/**
 * Splits `text` on delimiters outside quotes and brackets, stopping after `limit`
 * splits. Empty segments are kept, so callers can tell a missing part from an absent
 * one. Quotes have no escapes: use the other quote type inside a quoted string.
 *
 * Tracks nesting depth only, so a stray closer at the top level is ignored. Validate
 * the structure with `warnUnbalanced`.
 */
function split(text: string, isDelimiter: Delimiter, limit = Infinity): string[] {
  const parts: string[] = [];
  let start = 0;
  let depth = 0;
  let quote = '';

  for (let i = 0; i < text.length && parts.length < limit; i++) {
    const char = text.charAt(i);

    if (quote) {
      if (char === quote) {
        quote = '';
      }
    } else if (char === "'" || char === '"') {
      quote = char;
    } else if (OPENERS.includes(char)) {
      depth++;
    } else if (CLOSERS.includes(char)) {
      depth = Math.max(0, depth - 1);
    } else if (!depth && isDelimiter(text, i)) {
      parts.push(text.slice(start, i));
      start = i + 1;
    }
  }

  parts.push(text.slice(start));
  return parts;
}

/** Warns when `text` has an unclosed quote, an unclosed bracket, or a mismatched closer. */
function warnUnbalanced(text: string): void {
  if (!isBalanced(text)) {
    warn(`Unbalanced quotes or brackets in '${text}'.`);
  }
}

function isBalanced(text: string): boolean {
  const open: string[] = [];
  let quote = '';

  for (const char of text) {
    if (quote) {
      if (char === quote) {
        quote = '';
      }
    } else if (char === "'" || char === '"') {
      quote = char;
    } else if (OPENERS.includes(char)) {
      open.push(char);
    } else if (CLOSERS.includes(char) && open.pop() !== OPENERS[CLOSERS.indexOf(char)]) {
      return false;
    }
  }

  return !quote && !open.length;
}

/**
 * Parse JSON with recursive check that blocks prototype pollution keys.
 */
export function safeJSONParse(text: string): unknown {
  return JSON.parse(text, (key, value) => {
    if (KEY_BLOCKLIST.includes(key)) {
      if (__DEV__) {
        warn(`Blocked forbidden key in JSON: '${key}'.`);
      }
      return undefined;
    }
    return value;
  });
}

/**
 * Checks if a string is enclosed in matching quotation marks.
 */
function isInQuotes(val: string) {
  if (val.length < 2) {
    return false;
  }
  const first = val[0];
  const last = val[val.length - 1];

  return (first === '"' || first === "'") && first === last;
}

/**
 * Strips matching outer quotes from a string and trims the result.
 */
export function stripQuotes(val: string) {
  if (isInQuotes(val)) {
    return val.slice(1, -1).trim();
  }
  return val;
}
