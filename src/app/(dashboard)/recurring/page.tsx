import { redirect } from "next/navigation";

/** The recurring payments are a tab of «Операції»; old links and bookmarks land there. */
export default function RecurringPage() {
  redirect("/transactions?tab=recurring");
}
