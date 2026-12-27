import type { RouseApp } from '../app';
import {
  DEFAULT_PLACE_POSITION,
  PLACE_POSITIONS,
  type PlacePosition,
  type PlaceOperation,
  STORE_PREFIX,
  toPlacePosition,
} from '../core/constants';
import { warn } from '../core/diagnostics';
import { dispatchFrom } from '../core/dispatch';
import type { PlaceOptions } from '../types';
import { queryTargets } from '../core/elements';
import { parseDirectiveValue } from '../core/parser';

/**
 * Places `content` into `target`, backing `app.place()`. Returns `true` if at least
 * one target received it. An unknown position warns and places nothing.
 *
 * Resolves selectors within `app.root`, as `rz-place` does. Resolving against `document`
 * could reach into a nested app and match elements `rz-place` wouldn't.
 */
export function placeContent(
  app: RouseApp,
  target: Element | string,
  content: string,
  options: PlaceOptions = {},
): boolean {
  const requested = options.position ?? DEFAULT_PLACE_POSITION;
  const position = toPlacePosition(requested);

  // Skipped rather than guessed: `innerHTML` would replace the target's content
  if (!position) {
    if (__DEV__) {
      warn(
        `Unknown position '${requested}' in app.place(). Skipping. Positions: ${PLACE_POSITIONS.join(', ')}.`,
      );
    }
    return false;
  }

  let targets: Element[] = [];
  if (typeof target === 'string') {
    targets = queryPlaceTargets(app.root, target);
  } else if (target instanceof Element) {
    targets = [target];
  } else {
    if (__DEV__) {
      warn(`Targets in app.place() must be an element or a selector. Got '${target}'.`);
    }
  }

  let placed = false;
  for (const el of targets) {
    if (placeInto(el, app.root, content, position, 'programmatic')) {
      placed = true;
    }
  }

  return placed;
}

/**
 * Writes `content` at `position` relative to `target`, firing a cancelable
 * `rz:dom:place:before` first and `rz:dom:place` after. Every placement, routed or
 * programmatic, goes through here. Returns `false` if a listener canceled it.
 *
 * Both events fire from the parent for `outerHTML` and `delete`, since the target is
 * replaced or removed.
 */
export function placeInto(
  target: Element,
  root: Element,
  content: string,
  position: PlacePosition,
  source: 'fetch' | 'sse' | 'programmatic',
): boolean {
  const dispatcherEl =
    position === 'outerHTML' || position === 'delete'
      ? target.parentElement || target
      : target;

  const beforeEvent = dispatchFrom(
    dispatcherEl,
    root,
    'rz:dom:place:before',
    { target, position, payload: content, source },
    { cancelable: true },
  );

  if (beforeEvent.defaultPrevented) {
    return false;
  }
  const finalContent = beforeEvent.detail.payload;

  switch (position) {
    case 'delete':
      target.remove();
      break;
    case 'innerHTML':
      target.innerHTML = finalContent;
      break;
    case 'outerHTML':
      target.outerHTML = finalContent;
      break;
    default:
      target.insertAdjacentHTML(position, finalContent);
  }

  dispatchFrom(dispatcherEl, root, 'rz:dom:place', {
    target,
    position,
    payload: finalContent,
    source,
  });

  return true;
}

/**
 * Resolves the value of `rz-place`, or of `Rouse-Place` with `fromOverride`, into
 * placement operations. A position alone targets `triggerEl`. Without one, it warns and
 * is skipped, since falling back to the app root would replace or remove the whole app.
 *
 * Commas separate placements, not selectors. To share one position across a selector
 * list, quote it, as in `beforeend: '#log, #status'`.
 */
export function readPlace(
  value: string,
  triggerEl: Element | undefined,
  appRoot: Element,
  fromOverride: boolean,
): PlaceOperation[] {
  const hostEl = triggerEl ?? appRoot;
  const placements: PlaceOperation[] = [];

  // Three forms: `position: selector`, a position alone, which targets the trigger element,
  // or a selector alone, which takes the default position
  for (const [key, val] of parseDirectiveValue(value)) {
    const store = key.startsWith(STORE_PREFIX) ? key : val;
    if (store?.startsWith(STORE_PREFIX)) {
      if (__DEV__) {
        warn(
          `${placeLabel(fromOverride)}: '${store}' names a store. Use ${fromOverride ? 'Rouse-Deposit' : 'data-rz-deposit'} for store targets.`,
          hostEl,
        );
      }
      continue;
    }

    const position = toPlacePosition(key);

    if (val) {
      // Skipped rather than guessed: `innerHTML` would replace the target's content
      if (!position) {
        if (__DEV__) {
          warn(
            `${placeLabel(fromOverride)}: unknown position '${key}'. Skipping. Positions: ${PLACE_POSITIONS.join(', ')}.`,
            hostEl,
          );
        }
        continue;
      }
      placements.push({
        position,
        targets: queryPlaceTargets(appRoot, val, hostEl, fromOverride),
      });
    } else if (position) {
      if (triggerEl) {
        placements.push({ targets: [triggerEl], position });
      } else if (__DEV__) {
        warn(
          `${placeLabel(fromOverride)}: '${key}' needs a selector, because no element made this request. Skipping. Write '${key}: <selector>', or pass 'triggerEl' to app.fetch().`,
        );
      }
    } else {
      placements.push({
        targets: queryPlaceTargets(appRoot, key, hostEl, fromOverride),
        position: DEFAULT_PLACE_POSITION,
      });
    }
  }

  return placements;
}

/**
 * Resolves a placement selector against every match within `root`, including `root`
 * itself. An invalid selector matches nothing. Shared by `rz-place` and `app.place()`.
 */
function queryPlaceTargets(
  root: Element,
  selector: string,
  hostEl?: Element,
  fromOverride = false,
): Element[] {
  const targets = queryTargets(root, selector);
  // `app.place()` takes its target and content as strings, so swapped arguments compile.
  // This warning is what catches them.
  if (__DEV__ && targets.length === 0) {
    if (hostEl) {
      warn(`${placeLabel(fromOverride)}: no targets found for '${selector}'.`, hostEl);
    } else {
      warn(`No targets found for '${selector}' in app.place().`);
    }
  }

  return targets;
}

/** Names where a placement value came from, for a warning's label. */
function placeLabel(fromOverride: boolean) {
  return fromOverride ? 'Rouse-Place' : 'rz-place';
}
