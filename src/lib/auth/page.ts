import { redirect } from "next/navigation";
import { signInHref } from "@/lib/demo/start";
import { accountOf, getUserId } from "./index";

/**
 * For pages where work starts that only an account can keep: anyone else creates an account or signs in first and comes
 * back to `back`, before picking a file or typing anything.
 */
export const requireAccountPage = async (back: string): Promise<void> => {
  if (!accountOf(await getUserId()).signedIn) redirect(signInHref(back, "signup"));
};
