import type { RouseApp } from '../app';
import { warn } from '../core/diagnostics';
import { parseFetchSubject } from '../core/parser';
import { dispatchTrigger } from '../dom/events';
import { runFetch } from '../net/fetch-engine';
import type { MountedDirective, TriggerSubjectPair, VoidFn } from '../types';

/** Returns an anchor's `href`, a form's `action`, or `''` for any other element. */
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
 * Binds each `[trigger]: [[METHOD] URL]` pair to a fetch and returns the cleanups.
 * Pairs without a URL fall back to the element's `href` or `action` when triggered.
 */
function bindFetchPairs(
  el: Element,
  app: RouseApp,
  pairs: TriggerSubjectPair[],
): VoidFn[] {
  // Links and forms may receive their URL after mount (via `rz-attr` or a submitter's
  // `formaction`), so validate it at trigger time rather than mount time.
  const isLinkOrForm = el instanceof HTMLAnchorElement || el instanceof HTMLFormElement;

  let warnedMissingUrl = false;

  return pairs.flatMap(({ trigger, subject }) => {
    const parsed = subject ? parseFetchSubject(subject) : {};

    // Missing URL, or the value omitted a trigger so the URL was parsed as one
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
