/** Where the first-visit and demo controls lead. Pure, so it can be tested without a browser. */

/**
 * The sign-in page, returning to `target` (a path on this site) afterwards. `mode` says whether it
 * opens on signing in or on creating an account; without it the page decides.
 */
export const signInHref = (target: string, mode?: "signin" | "signup"): string =>
  `/sign-in?next=${encodeURIComponent(target)}${mode ? `&mode=${mode}` : ""}`;

/** A link to something that needs an account: a visitor without one creates it on the way. */
export const accountHref = (signedIn: boolean, target: string): string => (signedIn ? target : signInHref(target, "signup"));

export const UPLOAD_PATH = "/import";
export const ADD_ACCOUNT_PATH = "/accounts?add=1";

/**
 * Whether a data page shows only the start block instead of its content: nothing to show yet, unless
 * the visitor asked for the form that adds the first account by hand.
 */
export const showsStart = (page: { onData: boolean; hasData: boolean; href: string; add: string | null }): boolean =>
  page.onData && !page.hasData && !(page.href === "/accounts" && page.add === "1");
