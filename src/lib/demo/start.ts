/** Where the first-visit and demo controls lead. Pure, so it can be tested without a browser. */

/** The sign-in page, returning to `target` (a path on this site) afterwards. */
export const signInHref = (target: string): string => `/sign-in?next=${encodeURIComponent(target)}`;

/** A link to something that needs an account: a visitor without one signs in on the way. */
export const accountHref = (signedIn: boolean, target: string): string => (signedIn ? target : signInHref(target));

export const UPLOAD_PATH = "/chat";
export const ADD_ACCOUNT_PATH = "/accounts?add=1";

/**
 * Whether a data page shows only the start block instead of its content: nothing to show yet, unless
 * the visitor asked for the form that adds the first account by hand.
 */
export const showsStart = (page: { onData: boolean; hasData: boolean; href: string; add: string | null }): boolean =>
  page.onData && !page.hasData && !(page.href === "/accounts" && page.add === "1");
