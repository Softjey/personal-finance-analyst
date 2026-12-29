"use client";

/** The page of someone with their own assistant: a way into each, and the two quieter things. */
import { ArrowUpRightIcon, ChevronRightIcon, MessageSquareIcon, MoreHorizontalIcon, PlusIcon, SparkleIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { BrandMark } from "@/components/mcp/brand-mark";
import { dialogButton, ResponsiveDialog } from "@/components/shared/responsive-dialog";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useI18n } from "@/lib/i18n-context";
import { cn } from "@/lib/utils";
import { chatHome, type ConnectedAssistant } from "./connected";

const quiet = "flex min-h-[68px] w-full cursor-pointer items-center gap-3 rounded-2xl bg-muted px-3.5 py-3 text-left text-foreground hover:bg-brand-soft hover:text-foreground";

export function Hub({ assistants, onConnect, onMemory }: { assistants: ConnectedAssistant[]; onConnect: () => void; onMemory: () => void }) {
  const { t } = useI18n();
  const router = useRouter();
  const [leaving, setLeaving] = useState<ConnectedAssistant | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const disconnect = async (assistant: ConnectedAssistant) => {
    setBusy(true);
    setFailed(false);
    const results = await Promise.all(
      assistant.grants.map((id) =>
        fetch("/api/connections", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ id }) })
          .then((response) => response.ok)
          .catch(() => false)
      )
    );
    setBusy(false);
    if (results.every(Boolean)) setLeaving(null);
    else setFailed(true);
    router.refresh();
  };

  return (
    <div className="mx-auto mt-6 flex w-full max-w-[640px] flex-col gap-3.5 max-md:mt-0">
      <ul className="grid grid-cols-2 gap-3 max-sm:grid-cols-1">
        {assistants.map((assistant) => {
          const { id, name } = assistant;
          const href = chatHome(id);
          const body = (
            <>
              <BrandMark assistant={id} bare className="size-12" />
              <span className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="truncate text-lg font-semibold">{name}</span>
                {href && (
                  <span className="flex items-center gap-1 text-ui font-medium text-primary">
                    {t("asst.own.open")}
                    <ArrowUpRightIcon aria-hidden="true" className="size-3.5" />
                  </span>
                )}
              </span>
            </>
          );
          const card = "flex min-w-0 flex-1 items-center gap-3.5 rounded-sheet border bg-card p-4.5 text-foreground shadow-card hover:text-foreground";
          return (
            <li key={id} className="relative flex min-w-0">
              {href ? (
                <a href={href} className={cn(card, "hover:border-primary")} aria-label={t("asst.own.open_named", { name })} {...(href.startsWith("https:") && { target: "_blank", rel: "noreferrer" })}>
                  {body}
                </a>
              ) : (
                <div className={card}>{body}</div>
              )}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon" className="absolute top-2 right-2 size-7 text-muted-foreground" aria-label={t("asst.own.disconnect", { name })}>
                    <MoreHorizontalIcon aria-hidden="true" className="size-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem className="rounded-lg px-3 py-2 text-sm text-bad data-[highlighted]:bg-bad-soft" onSelect={() => setLeaving(assistant)}>
                    {t("asst.own.disconnect", { name })}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </li>
          );
        })}
      </ul>
      <button type="button" onClick={onConnect} className="flex min-h-[52px] cursor-pointer items-center justify-center gap-2 rounded-2xl border border-dashed border-muted-foreground/40 bg-transparent text-sm font-semibold hover:border-primary">
        <PlusIcon aria-hidden="true" className="size-4" />
        {t("asst.own.more")}
      </button>
      <div className="mt-4 grid grid-cols-2 gap-2.5 max-sm:grid-cols-1">
        <Link href="/chat?view=chat" className={quiet}>
          <Tile>
            <MessageSquareIcon aria-hidden="true" className="size-4.5" />
          </Tile>
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="text-sm font-semibold">{t("asst.our.title")}</span>
            <span className="text-xs text-muted-foreground">{t("asst.our.weaker")}</span>
          </span>
          <ChevronRightIcon aria-hidden="true" className="size-4 flex-none text-muted-foreground" />
        </Link>
        <button type="button" className={cn(quiet, "border-0")} onClick={onMemory}>
          <Tile>
            <SparkleIcon aria-hidden="true" className="size-4.5" />
          </Tile>
          <span className="min-w-0 flex-1 text-sm font-semibold">{t("asst.memory.title")}</span>
          <ChevronRightIcon aria-hidden="true" className="size-4 flex-none text-muted-foreground" />
        </button>
      </div>

      <ResponsiveDialog
        open={leaving !== null}
        // As in the design: two answers and no cross.
        className="md:w-[400px] [&>div:first-child>button]:hidden"
        onOpenChange={(open) => !open && (setLeaving(null), setFailed(false))}
        title={t("asst.disconnect.title", { name: leaving?.name ?? "" })}
        footer={
          <>
            <Button className={cn(dialogButton, "rounded-[10px] font-semibold text-foreground")} onClick={() => setLeaving(null)}>
              {t("asst.cancel")}
            </Button>
            <Button className={cn(dialogButton, "rounded-[10px] border-0 bg-danger font-semibold text-white hover:bg-danger/90 hover:text-white")} disabled={busy} onClick={() => leaving && void disconnect(leaving)}>
              {t("asst.disconnect.confirm")}
            </Button>
          </>
        }
      >
        <p className="text-sm text-muted-foreground">{t("asst.disconnect.body")}</p>
        {failed && (
          <p className="text-ui text-bad" role="alert">
            {t("mcp.list.error")}
          </p>
        )}
      </ResponsiveDialog>
    </div>
  );
}

function Tile({ children }: { children: React.ReactNode }) {
  return <span className="grid size-9 flex-none place-items-center rounded-[10px] bg-card text-primary">{children}</span>;
}
