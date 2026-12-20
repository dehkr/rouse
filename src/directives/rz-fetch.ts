import type { RouseApp } from '../app';
import { warn } from '../core/diagnostics';
import { parseFetchSubject } from '../core/parser';
import { dispatchTrigger } from '../dom/events';
import { runFetch } from '../net/fetch-engine';
import type { MountedDirective, TriggerSubjectPair, VoidFn } from '../types';

/** Returns an anchor's `href` or a form's `action`, and `''` for any other element. */
function nativeUrl(el: Element): string {
  if (el instanceof HTMLAnchorElement) {
    return el.getAttribute('href') ?? '';
  }
  if (el instanceof HTMLFormElement) {
    return el.getAttribute('action') ?? '';
  }
  return '';
}

function warnMissingUrl(el: Element) {
  warn(
    `rz-fetch: no URL found. Configure it using data-rz-fetch (with at least one leading trigger), or a native 'href', 'action', or 'formaction' attribute.`,
    el,
  );
}

/**
 * Binds each `[trigger]: [[METHOD] URL]` pair to a fetch and returns the cleanups. A pair
 * without a URL uses the element's `href` or `action` as it reads when the trigger fires.
 */
function bindFetchPairs(
  el: Element,
  app: RouseApp,
  pairs: TriggerSubjectPair[],
): VoidFn[] {
  // A link or form may get its URL after mount, from `rz-attr` or a submitter's
  // `formaction`, so its URL is checked when the trigger fires. Any other element
  // needs one in the value.
  const isLinkOrForm = el instanceof HTMLAnchorElement || el instanceof HTMLFormElement;

  let warnedMissingUrl = false;

  return pairs.flatMap(({ trigger, subject }) => {
    const parsed = subject ? parseFetchSubject(subject) : {};

    // Either none is configured, or the value has no trigger and the URL was read as one
    if (!parsed.url && !isLinkOrForm) {
      if (__DEV__ && !warnedMissingUrl) {
        warnMissingUrl(el);
        warnedMissingUrl = true;
      }
      return [];
    }

    return [
      dispatchTrigger(trigger, {
        el,
        app,
        suppressNavigation: true,
        action: (e?: Event) => {
          const submitter = e instanceof SubmitEvent ? e.submitter : null;
          const url = parsed.url || nativeUrl(el);
          if (!url && !submitter?.getAttribute('formaction')) {
            if (__DEV__) {
              warnMissingUrl(el);
            }
            return;
          }
          void runFetch(app, { ...parsed, url, triggerEl: el, submitter });
        },
      }),
    ];
  });
}

export const rzFetch = {
  slug: 'fetch',
  mount: bindFetchPairs,
} satisfies MountedDirective;
