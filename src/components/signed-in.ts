/**
 * The one place that asks whether this visitor has an account.
 * JOIN with accounts: `return useAccount().signedIn` from "@/lib/account-context".
 */
export const useSignedIn = (): boolean => false;
