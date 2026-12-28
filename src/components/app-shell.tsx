"use client";

/**
 * The frame of every page of the app: a sidebar on a wide window, a rail of icons on a narrow one, a
 * header and a bottom bar on a phone. Pages bring their own heading and controls.
 */
import { LogInIcon } from "lucide-react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import type { ReactNode } from "react";
import { BrandLogo } from "@/components/brand-logo";
import { DemoBanner } from "@/components/demo-button";
import { AddIcon, UploadIcon } from "@/components/icons";
import { GuestStart } from "@/components/guest/start";
import { AppFooter } from "@/components/settings/app-footer";
import { AccountMenu } from "@/components/shell/account-menu";
import { CANVAS_PATHS, DATA_PATHS, NAV, type NavItem } from "@/components/shell/nav";
import { StartScreen } from "@/components/start-screen";
import { useAccount } from "@/lib/account-context";
import { showsStart, signInHref, UPLOAD_PATH } from "@/lib/demo/start";
import { useFinance } from "@/lib/finance-context";
import { useI18n } from "@/lib/i18n-context";
import { cn } from "@/lib/utils";

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { t } = useI18n();
  const f = useFinance();
  const { signedIn, email } = useAccount();
  const add = useSearchParams().get("add");
  const start = showsStart({ onData: DATA_PATHS.includes(pathname), hasData: f.allAccounts.length > 0, href: pathname, add });

  // A visitor with nothing yet gets a page of its own, without the sidebar.
  if (start && !signedIn) return <GuestStart />;

  const current = (item: NavItem) => item.paths.includes(pathname);
  const signIn = !email && (
    <Link href={signInHref(pathname, "signin")} className="flex min-h-11 items-center justify-center gap-2 rounded-lg px-2 text-sm font-medium text-primary hover:bg-muted md:min-h-10">
      <LogInIcon aria-hidden="true" className="size-4.5 flex-none" />
      <span className="md:max-lg:sr-only">{t("auth.signIn")}</span>
    </Link>
  );

  const sideLink = (item: NavItem) => (
    <Link
      key={item.href}
      href={item.href}
      title={t(`nav.${item.label}`)}
      aria-current={current(item) ? "page" : undefined}
      className={cn(
        "flex h-10 items-center gap-2.5 rounded-lg px-2.5 text-sm max-lg:justify-center max-lg:px-0",
        current(item) ? "bg-brand-soft font-semibold text-primary hover:text-primary" : "font-medium text-ink-2 hover:bg-muted"
      )}
    >
      <item.icon className="size-4.5 flex-none" />
      <span className="truncate max-lg:sr-only">{t(`nav.${item.label}`)}</span>
    </Link>
  );

  const barLink = (item: NavItem) => (
    <Link
      key={item.href}
      href={item.href}
      aria-current={current(item) ? "page" : undefined}
      className={cn("flex min-h-14 min-w-0 flex-col items-center justify-center gap-1 text-center text-2xs font-medium", current(item) ? "text-primary" : "text-muted-foreground")}
    >
      <item.icon className="size-5 flex-none" />
      <span className="w-full truncate">{t(`nav.${item.short}`)}</span>
    </Link>
  );

  return (
    <div className={cn("flex min-h-dvh max-md:flex-col", CANVAS_PATHS.includes(pathname) && "bg-canvas")}>
      <aside className="sticky top-0 flex h-dvh w-60 flex-none flex-col gap-4 overflow-y-auto bg-sidebar px-3 py-4 max-lg:w-16 max-md:hidden">
        <Link href="/" className="flex h-10 flex-none items-center gap-2.5 rounded-lg px-1.5 text-base font-semibold max-lg:justify-center max-lg:px-0">
          <BrandLogo />
          <span className="max-lg:sr-only">My Finance</span>
        </Link>
        <Link href={UPLOAD_PATH} title={t("nav.add")} className="flex h-10 flex-none items-center justify-center gap-2 rounded-lg bg-primary text-sm font-medium text-primary-foreground hover:bg-primary/90 hover:text-primary-foreground">
          <UploadIcon className="size-4.5 flex-none" />
          <span className="max-lg:sr-only">{t("nav.add")}</span>
        </Link>
        <nav className="flex flex-col gap-0.5" aria-label={t("a11y.sections")}>
          {NAV.map(sideLink)}
        </nav>
        <div className="mt-auto flex flex-col gap-1">
          {signIn}
          <AccountMenu variant="side" />
        </div>
      </aside>

      <header className="flex items-center gap-2.5 py-3 pr-2.5 pl-4 md:hidden">
        <BrandLogo />
        <span className="min-w-0 flex-1 truncate text-base font-semibold">My Finance</span>
        {signIn}
        <AccountMenu variant="bar" />
      </header>

      <main className={cn("flex min-w-0 flex-1 flex-col gap-4 p-6 max-md:pt-1 max-md:pb-28", CANVAS_PATHS.includes(pathname) ? "max-md:px-3.5 max-md:[--page-gutter:14px]" : "max-md:px-4")}>
        {f.isDemo && <DemoBanner />}
        {start ? <StartScreen /> : children}
        <AppFooter />
      </main>

      {/* While typing in the chat, the navigation makes room for the keyboard. */}
      <nav className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 bg-sidebar px-1 pt-1 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:hidden [body:has(.chat-composer_textarea:focus,[data-chat-instructions]:focus)_&]:hidden" aria-label={t("a11y.sections")}>
        {NAV.slice(0, 2).map(barLink)}
        <Link href={UPLOAD_PATH} aria-label={t("nav.add")} className="grid size-12 place-items-center self-center justify-self-center rounded-full bg-primary text-primary-foreground hover:text-primary-foreground">
          <AddIcon size={22} />
        </Link>
        {NAV.slice(2).map(barLink)}
      </nav>
    </div>
  );
}
