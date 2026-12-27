"use client";

import { createContext, useContext } from "react";
import type { AssistantId } from "@/lib/oauth/assistants";

/** Who is looking at the page, as the server saw the session. */
export interface Account {
  /** The account's email; null for guests and signed-out visitors. */
  email: string | null;
  /** A user without an account: has a session and data (the demo), but no email. */
  isGuest: boolean;
  /** True only with an account. Guests and signed-out visitors are sent to /sign-in. */
  signedIn: boolean;
  /** The assistants connected to the account, for the buttons that hand an action to one of them. */
  assistants: AssistantId[];
}

export const SIGNED_OUT: Account = { email: null, isGuest: false, signedIn: false, assistants: [] };

const AccountContext = createContext<Account>(SIGNED_OUT);

export function AccountProvider({ account, children }: { account: Account; children: React.ReactNode }) {
  return <AccountContext.Provider value={account}>{children}</AccountContext.Provider>;
}

export const useAccount = (): Account => useContext(AccountContext);
