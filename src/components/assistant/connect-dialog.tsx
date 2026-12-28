"use client";

/** Connecting an assistant without leaving the page: a choice, then the one assistant's way in. */
import { ArrowUpRightIcon } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { BrandMark } from "@/components/mcp/brand-mark";
import { ASSISTANTS, assistantInfo, type AssistantInfo } from "@/components/mcp/catalog";
import { assistantSetup } from "@/components/mcp/setup";
import { ResponsiveDialog } from "@/components/shared/responsive-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/lib/i18n-context";
import type { AssistantId } from "@/lib/oauth/assistants";
import { CopyButton } from "./copy-button";

const FIRST: readonly AssistantId[] = ["chatgpt", "claude", "gemini", "grok"];

export interface ConnectDialogProps {
  /** "all" for the choice, an assistant's id for its page, null while closed. */
  view: string | null;
  onPick: (id: AssistantId) => void;
  onBack: () => void;
  onClose: () => void;
  connected: ReadonlySet<AssistantId>;
  url: string;
  /** False for localhost and plain http, which cloud assistants cannot reach. */
  publicUrl: boolean;
  chatgptPlugin: string | null;
}

export function ConnectDialog({ view, onPick, onBack, onClose, connected, ...server }: ConnectDialogProps) {
  const { t } = useI18n();
  const info = ASSISTANTS.find((item) => item.id === view);
  return (
    <ResponsiveDialog
      open={view !== null}
      onOpenChange={(open) => !open && onClose()}
      size="md"
      className="md:w-[560px] [&>div:last-child]:gap-4"
      title={info ? t("asst.connect.title_named", { name: info.name }) : t("asst.connect.title")}
      onBack={info ? onBack : undefined}
    >
      {info ? <Assistant key={info.id} info={info} {...server} /> : <Choice onPick={onPick} connected={connected} />}
    </ResponsiveDialog>
  );
}

function Choice({ onPick, connected }: { onPick: (id: AssistantId) => void; connected: ReadonlySet<AssistantId> }) {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const wanted = query.trim().toLowerCase();
  const rest = ASSISTANTS.filter((item) => !FIRST.includes(item.id) && item.name.toLowerCase().includes(wanted));
  return (
    <>
      <div className="grid flex-none grid-cols-4 gap-2 max-xs:grid-cols-2">
        {FIRST.map((id) => (
          <button key={id} type="button" className="flex min-h-24 cursor-pointer flex-col items-center justify-center gap-2 rounded-[14px] border bg-card px-1 text-sm font-semibold hover:border-primary" onClick={() => onPick(id)}>
            <BrandMark assistant={id} bare className="size-9" />
            {assistantInfo(id).name}
            {connected.has(id) && <span className="text-2xs font-medium text-primary">✓ {t("asst.connect.connected")}</span>}
          </button>
        ))}
      </div>
      <Input type="search" className="h-11 flex-none" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t("asst.connect.search")} aria-label={t("asst.connect.search")} />
      <ul className="grid flex-none grid-cols-2 gap-1.5">
        {rest.map((item) => (
          <li key={item.id}>
            <button type="button" className="flex min-h-11 w-full cursor-pointer items-center gap-2.5 rounded-[10px] bg-muted px-2.5 text-left text-sm hover:bg-brand-soft" onClick={() => onPick(item.id)}>
              <BrandMark assistant={item.id} bare className="size-[22px]" />
              <span className="min-w-0 flex-1 truncate">{item.name}</span>
              {connected.has(item.id) && <span aria-label={t("asst.connect.connected")} className="text-primary">✓</span>}
            </button>
          </li>
        ))}
      </ul>
      <p className="text-ui text-muted-foreground empty:hidden" role="status">
        {rest.length ? "" : t("mcp.search.none")}
      </p>
      <Link href="/connect" className="self-start text-ui text-muted-foreground underline underline-offset-3">
        {t("asst.connect.developers")}
      </Link>
    </>
  );
}

const big = "min-h-12 w-full flex-none rounded-[10px] text-[15px] font-semibold whitespace-normal";

function Assistant({ info, url, publicUrl, chatgptPlugin }: { info: AssistantInfo; url: string; publicUrl: boolean; chatgptPlugin: string | null }) {
  const { t } = useI18n();
  const { id, name } = info;
  const setup = assistantSetup(id, { url, chatgptPlugin });
  const [copied, setCopied] = useState<boolean | null>(null);
  if (!publicUrl && info.cloud) return <p className="rounded-[10px] bg-brand-soft px-3 py-2.5 text-sm">{t("mcp.local", { name })}</p>;

  const label = setup.block.kind === "address" ? t("asst.connect.address") : setup.block.kind === "command" ? t("asst.connect.command") : (setup.block.name ?? t("asst.connect.settings"));
  const external = setup.install ?? (setup.open && { href: setup.open.href, newTab: true });
  return (
    <>
      <div className="flex flex-none justify-center">
        <BrandMark assistant={id} bare className="size-14" />
      </div>
      {external && (
        <Button asChild variant="default" className={big}>
          {/* App links must open in place: a new tab would stay behind, empty. */}
          <a
            href={external.href}
            {...(external.newTab && { target: "_blank", rel: "noreferrer" })}
            onClick={() => {
              if (!setup.open) return;
              // The click still opens the page when copying fails; the address is below.
              if (!navigator.clipboard) return setCopied(false);
              navigator.clipboard.writeText(setup.open.copy).then(
                () => setCopied(true),
                () => setCopied(false)
              );
            }}
          >
            {setup.install ? t("asst.connect.button") : t("asst.connect.open_named", { name })}
            <ArrowUpRightIcon aria-hidden="true" className="size-4" />
          </a>
        </Button>
      )}
      {copied !== null && (
        <p className="text-center text-ui text-muted-foreground" role="status">
          {t(copied ? "mcp.open.copied" : "mcp.open.failed")}
        </p>
      )}
      {setup.prompt && (
        <div className="flex flex-none flex-col gap-2">
          {/* Without a one-click button the prompt is the way in. */}
          <CopyButton text={t(setup.prompt.key, setup.prompt.params)} label={t("asst.connect.copy_prompt")} variant={external ? "outline" : "default"} className={big} />
          <span className="text-center text-xs text-muted-foreground">{t("asst.connect.prompt_hint", { name })}</span>
        </div>
      )}
      <div className="flex flex-none flex-col gap-3 border-t pt-4">
        <h3 className="text-sm font-semibold">{t("asst.connect.manual")}</h3>
        <ol className="flex flex-col gap-2.5">
          {setup.steps.map((key, index) => (
            <li key={key} className="flex items-start gap-3 text-sm leading-[1.55]">
              <span aria-hidden="true" className="grid size-6 flex-none place-items-center rounded-full bg-brand-soft text-xs font-semibold text-primary">
                {index + 1}
              </span>
              <span className="min-w-0 pt-px">{t(key)}</span>
            </li>
          ))}
        </ol>
        <Block label={label} text={setup.block.text} />
        {setup.noBrowser && (
          <>
            <p className="text-ui text-muted-foreground">{t(id === "codex" ? "mcp.manual.nobrowser.codex" : "mcp.manual.nobrowser")}</p>
            <Block label={t("asst.connect.command")} text={setup.noBrowser} />
          </>
        )}
        {info.note && <p className="text-ui text-muted-foreground">{t(`mcp.note.${id}`)}</p>}
      </div>
    </>
  );
}

function Block({ label, text }: { label: string; text: string }) {
  const { t } = useI18n();
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-ui text-muted-foreground">{label}</span>
      <div className="flex items-start gap-2 rounded-[10px] bg-muted py-1.5 pr-1.5 pl-3">
        <code tabIndex={0} className="min-w-0 flex-1 py-2 text-xs leading-[1.55] break-all whitespace-pre-wrap select-all">
          {text}
        </code>
        <CopyButton text={text} label={t("asst.connect.copy")} className="h-9 flex-none bg-card text-ui" />
      </div>
    </div>
  );
}
