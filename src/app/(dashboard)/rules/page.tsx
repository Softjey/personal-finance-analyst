import { redirect } from "next/navigation";

/** Rules are a tab of the «Categories and automation» page now. */
export default function RulesPage() {
  redirect("/categories?tab=rules");
}
