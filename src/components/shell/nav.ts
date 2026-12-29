/** The sections of the app, in the sidebar, the icon rail and the phone's bottom bar. */
import { AccountsIcon, AnalyticsIcon, AssistantIcon, OperationsIcon, type IconType } from "@/components/icons";

export interface NavItem {
  href: string;
  /** `nav.<label>` in the sidebar; `nav.<short>` under an icon of the phone's bar. */
  label: string;
  short: string;
  icon: IconType;
  /** Every path that counts as being in this section. */
  paths: readonly string[];
}

export const NAV: readonly NavItem[] = [
  { href: "/", label: "overview", short: "overview", icon: AnalyticsIcon, paths: ["/"] },
  { href: "/transactions", label: "transactions", short: "transactions", icon: OperationsIcon, paths: ["/transactions", "/recurring"] },
  { href: "/accounts", label: "accounts", short: "accounts.short", icon: AccountsIcon, paths: ["/accounts"] },
  { href: "/chat", label: "chat", short: "chat", icon: AssistantIcon, paths: ["/chat", "/connect"] },
];

/** The pages drawn as white cards on grey; the others are white with grey blocks. */
export const CANVAS_PATHS: readonly string[] = ["/", "/settings", "/categories", "/import", "/upload"];

/** The pages that show the person's figures, and so the start screen while there are none. */
export const DATA_PATHS: readonly string[] = ["/", "/categories", "/transactions", "/recurring", "/accounts"];
