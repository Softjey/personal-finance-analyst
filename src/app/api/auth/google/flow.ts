/** What the browser carries between leaving for Google and coming back. */
export const FLOW_COOKIE = "pfa_google";
export const FLOW_SECONDS = 10 * 60;

export interface Flow {
  state: string;
  nonce: string;
  verifier: string;
  next: string;
  /** Set to add Google to the signed-in account instead of signing in. */
  link: string | null;
  /** The visitor agreed that signing in removes the data this browser holds as a guest. */
  discard: boolean;
  /** The visitor agreed to delete the unconfirmed account that holds their Google address. */
  replace: boolean;
}

export const redirect = (location: string): Response =>
  new Response(null, { status: 303, headers: { Location: location, "Cache-Control": "no-store" } });
