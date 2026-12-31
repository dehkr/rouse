import type { HandlerCtx, ScopeSetup } from 'rousejs';
import { reactive } from 'rousejs';

/**
 * Scope for a collapsible section sidebar, rendered at build time as a list of `#id` links.
 *
 * **Required DOM structure:**
 * - A `nav` holding the links, and a button bound to `toggle`.
 *
 * **Side effects:**
 * - Sets `data-nav` on the root element to `open` or `collapsed`. CSS supplies the default.
 * - Saves the choice to localStorage while the sidebar is docked, not while it's a drawer.
 * - Sets `aria-current` on the link for the section being read.
 */
export const sectionNav: ScopeSetup = ({ app, host, term }) => {
  const nav = host.querySelector('nav');
  const button = host.querySelector('button');
  if (!nav || !button) {
    throw new Error("The 'section-nav' scope requires a nav and a button.");
  }

  const root = document.documentElement;
  // Matches the docked layout's media query in style.css
  const docked = matchMedia('(min-width: 1100px)');
  const state = reactive({ open: docked.matches && root.dataset.nav !== 'collapsed' });

  const sections = [...nav.querySelectorAll<HTMLAnchorElement>('a')].flatMap((link) => {
    const heading = document.getElementById(link.hash.slice(1));
    return heading ? [{ heading, link }] : [];
  });
  let current: HTMLAnchorElement | undefined;

  function setOpen(open: boolean) {
    state.open = open;
    root.dataset.nav = open ? 'open' : 'collapsed';
  }

  function savedCollapsed() {
    try {
      return localStorage.getItem('nav') === 'collapsed';
    } catch {
      return false;
    }
  }

  function closeDrawer() {
    if (!docked.matches && state.open) {
      setOpen(false);
    }
  }

  function track() {
    const link = sections.findLast(
      ({ heading }) => heading.getBoundingClientRect().top <= 120,
    )?.link;
    if (link === current) {
      return;
    }
    current?.removeAttribute('aria-current');
    link?.setAttribute('aria-current', 'true');
    link?.scrollIntoView({ block: 'nearest' });
    current = link;
  }

  app.on(docked, 'change', () => setOpen(docked.matches && !savedCollapsed()), {
    signal: term,
  });
  track();

  return {
    state,
    track,
    closeDrawer,
    toggle() {
      setOpen(!state.open);
      if (docked.matches) {
        try {
          localStorage.setItem('nav', state.open ? 'open' : 'collapsed');
        } catch {}
      }
    },
    follow({ e }: HandlerCtx) {
      if (e.target instanceof Element && e.target.closest('a')) {
        closeDrawer();
      }
    },
    escape() {
      if (!docked.matches && state.open) {
        closeDrawer();
        button.focus();
      }
    },
  };
};
