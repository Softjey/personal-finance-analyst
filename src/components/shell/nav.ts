/** The sections of the app, in the sidebar, the icon rail and the phone's bottom bar. */
import { LayoutGridIcon, ListIcon, MessageSquareIcon, WalletIcon, type LucideIcon } from "lucide-react";

export interface NavItem {
  href: string;
  /** `nav.<label>` in the sidebar; `nav.<short>` under an icon of the phone's bar. */
  label: string;
  short: string;
  icon: LucideIcon;
  /** Every path that counts as being in this section. */
  paths: readonly string[];
}

export const NAV: readonly NavItem[] = [
  { href: "/", label: "overview", short: "overview", icon: LayoutGridIcon, paths: ["/"] },
  { href: "/transactions", label: "transactions", short: "transactions", icon: ListIcon, paths: ["/transactions", "/recurring"] },
  { href: "/accounts", label: "accounts", short: "accounts.short", icon: WalletIcon, paths: ["/accounts"] },
  { href: "/chat", label: "chat", short: "chat", icon: MessageSquareIcon, paths: ["/chat", "/connect"] },
];

/** The pages that show the person's figures, and so the start screen while there are none. */
export const DATA_PATHS: readonly string[] = ["/", "/categories", "/transactions", "/recurring", "/accounts"];
