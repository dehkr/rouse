import type { RouseApp } from '../app';
import { warn } from '../core/diagnostics';
import { parseFetchSubject } from '../core/parser';
import { dispatchTrigger } from '../dom/events';
import { runFetch } from '../net/fetch-engine';
import type { StandaloneDirective, TriggerSubjectPair, VoidFn } from '../types';

/** Returns the URL from an anchor's `href` or a form's `action`, or `''`. */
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
 * Binds `[trigger]: [[METHOD] URL]` pairs to fetch requests, sharing the resolved URL
 * across triggers and returning their cleanups.
 */
function bindFetchPairs(
  el: Element,
  app: RouseApp,
  pairs: TriggerSubjectPair[],
): VoidFn[] {
  const elementUrl = nativeUrl(el);

  // Forms without a URL at mount can still receive one from a submitter's `formaction`
  const deferUrl = el instanceof HTMLFormElement;

  let warnedMissingUrl = false;

  return pairs.flatMap(({ trigger, subject }) => {
    const parsed = subject ? parseFetchSubject(subject) : {};

    const url = parsed.url || elementUrl;

    // Missing URL means either none is configured or a leading trigger was omitted
    if (!url && !deferUrl) {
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
          // A form can take its URL from the submitter's `formaction` at submit time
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
} as const satisfies StandaloneDirective;
