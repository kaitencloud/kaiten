import {
  type NavigateOptions,
  type RegisteredRouter,
  useRouter,
} from '@tanstack/react-router';
import { useEffect, useRef } from 'react';

/**
 * Where a route dialog stands: the path of its address and the search parameters it holds.
 * Any other parameter of the address does not matter.
 *
 * An address is compared as the router matches it. A path is the same whatever its capitals, the
 * slashes at its end or the way it encodes a character; a search value is the text that the
 * router's own parser reads from the address, so that a slug it writes between quotes (`2024`,
 * `true`) is the slug. A path is given as the router reads it, with its params decoded, and a
 * value as text (`'true'` for a flag): nothing is encoded or quoted by hand. Both the path of the
 * browser and the path given are decoded, so a path written as the address writes it is the
 * dialog's address too; what the comparison cannot tell is a param that itself holds a percent
 * sign followed by two hex digits, since a path built from decoded params is decoded once more,
 * and Kaiten's slugs are lower-case letters, digits and hyphens.
 */
type DialogAddress = {
  pathname: string;
  search?: Record<string, string>;
};

/** A page of the console, as the options of a navigation. Whether it replaces an entry is not its to say. */
type Page<TTo extends string | undefined> = Omit<
  NavigateOptions<RegisteredRouter, string, TTo>,
  'replace'
>;

const withoutTrailingSlash = (pathname: string) =>
  pathname.replace(/\/+$/, '') || '/';

/** A path as the router matches it: without its slashes at the end, decoded, in lower case. */
function comparable(pathname: string) {
  const path = withoutTrailingSlash(pathname);

  try {
    return decodeURIComponent(path).toLowerCase();
  } catch {
    // A percent sign that starts no escape: the path is compared as it is written.
    return path.toLowerCase();
  }
}

/**
 * What a dialog that has its own address does to leave it. A dialog is left by going back to
 * where it was opened from, so that the back button never opens a dialog that is done with, and
 * so that the history holds one entry for the page it leads to and not two.
 *
 * - `leave(toPageBeneath)` goes back when the history holds an entry below the dialog's. A
 *   dialog opened by its address alone (a link, a typed address) has none: it takes the place of
 *   its own entry with the page drawn beneath it, so that the console is left on that page and
 *   the back button does not leave the console for another site.
 * - `replaceWith(page)` takes the place of the dialog's entry with another page, as the page of
 *   what a creation created, or with the dialog's own address, when a parameter it holds changes.
 *
 * Both do nothing unless the router is still at the dialog's address, which is read from the
 * history at the moment of the call. A write that is on its way when the person presses the back
 * button, or follows a link, leaves them where they went when its answer lands.
 *
 * Nor do they do anything while a `leave` that went back waits for the browser to answer. The
 * history reports the dialog's address until that popstate comes, so a second call, from a button
 * pressed twice in one task, would go back a second time, out of the page the dialog leads to.
 */
export function useRouteDialog(address: DialogAddress) {
  const router = useRouter();
  const goingBack = useRef(false);

  // The history says that it moved (a popstate, a push, a replace): the back has been answered.
  useEffect(
    () =>
      router.history.subscribe(() => {
        goingBack.current = false;
      }),
    [router],
  );

  function isAtDialog() {
    const { pathname, search } = router.history.location;
    // The search as the router reads it, which is what the route's own search holds.
    const params: Record<string, unknown> = router.options.parseSearch(search);

    return (
      comparable(pathname) === comparable(address.pathname) &&
      Object.entries(address.search ?? {}).every(([name, value]) => {
        const held = params[name];

        return held !== undefined && String(held) === value;
      })
    );
  }

  // The dialog is the page that is shown, and no back that `leave` asked for waits for the browser.
  const isOpen = () => !goingBack.current && isAtDialog();

  function replaceEntry<TTo extends string | undefined>(page: Page<TTo>) {
    // The page is checked where a route writes it: the generics of `navigate` cannot follow a spread.
    void router.navigate({ ...page, replace: true } as never);
  }

  return {
    leave<TTo extends string | undefined = '.'>(toPageBeneath: Page<TTo>) {
      if (!isOpen()) {
        return;
      }
      if (router.history.canGoBack()) {
        // Set before the call: a history that moves at once notifies from within `back`.
        goingBack.current = true;
        router.history.back();
      } else {
        replaceEntry(toPageBeneath);
      }
    },
    replaceWith<TTo extends string | undefined = '.'>(page: Page<TTo>) {
      if (isOpen()) {
        replaceEntry(page);
      }
    },
  };
}
