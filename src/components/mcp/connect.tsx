"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent, type ReactNode } from "react";
import { ChevronRightIcon, LockIcon } from "lucide-react";
import { Field, inFieldInput } from "@/components/bits";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Input } from "@/components/ui/input";
import { ACCESS_LEVELS } from "@/lib/oauth/types";
import { useFinance } from "@/lib/finance-context";
import { LANG_LOCALE } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n-context";
import type { Connection } from "@/lib/oauth/tokens";
import { cn } from "@/lib/utils";
import { AccessOptions } from "./access-options";
import { AssistantAction } from "./assistant-action";
import { BrandMark } from "./brand-mark";
import { ASSISTANTS, SERVER, type AssistantInfo } from "./catalog";
import { CopyBlock } from "./copy-block";

const SIGN_IN = "/sign-in?next=/connect&mode=signup";

const sub = "text-ui text-muted-foreground";
const link = "text-primary underline underline-offset-2";
const noticeBox = "rounded-[10px] bg-brand-soft px-3 py-2.5 text-ui";
// Cards of one row share a height until somebody opens one.
const grid = "grid grid-cols-2 items-stretch gap-4 has-[[data-more][data-state=open]]:items-start max-[721px]:grid-cols-1";

export interface ConnectProps {
  url: string;
  /** False for localhost and plain http, which cloud assistants cannot reach. */
  publicUrl: boolean;
  signedIn: boolean;
  connections: Connection[];
  /** The ChatGPT plugin's directory page, once OpenAI lists it. */
  chatgptPlugin?: string | null;
}

export function Connect({ url, publicUrl, signedIn, connections, chatgptPlugin }: ConnectProps) {
  const { t } = useI18n();
  const { isDemo, allAccounts } = useFinance();
  const connected = new Set(connections.map((item) => item.assistant));
  const card = (info: AssistantInfo) => (
    <AssistantCard
      key={info.id}
      info={info}
      url={url}
      chatgptPlugin={chatgptPlugin}
      unreachable={!publicUrl && Boolean(info.cloud)}
      signedIn={signedIn}
      connected={connected.has(info.id)}
    />
  );

  return (
    <div className="flex max-w-[920px] min-w-0 flex-col gap-5 max-sm:gap-3 [&_p]:leading-normal">
      <Hero />
      <p className="-mt-2 mx-1 flex gap-2 text-ui text-muted-foreground max-sm:-mt-1 max-sm:mx-0.5 max-sm:text-xs">
        <LockIcon aria-hidden="true" className="mt-px size-4 flex-none" strokeWidth={1.75} />
        <span>
          {t("mcp.privacy")}{" "}
          <Link href="/privacy" className={link}>
            {t("mcp.privacy.more")}
          </Link>
        </span>
      </p>

      {signedIn && (isDemo || !allAccounts.length) && (
        <p className={noticeBox}>
          {t(isDemo ? "mcp.demo.line" : "mcp.empty.line")}{" "}
          <Link href="/chat" className={link}>
            {t("mcp.upload")}
          </Link>
        </p>
      )}

      {signedIn && connections.length > 0 && (
        <Card className="flex flex-col gap-2" aria-labelledby="mcp-ask">
          <CardTitle id="mcp-ask">{t("mcp.ask.title")}</CardTitle>
          <p className={sub}>{t("mcp.ask.body")}</p>
          <CopyBlock text={t("mcp.prompt")} />
        </Card>
      )}

      <ul className={grid}>{ASSISTANTS.filter((info) => info.main).map(card)}</ul>
      <MoreAssistants card={card} open={ASSISTANTS.some((info) => !info.main && connected.has(info.id))} />

      {/* Also for a guest: whatever was connected before accounts existed can still be disconnected. */}
      {connections.length > 0 && <Connections connections={connections} />}
      {signedIn && <Developers url={url} connections={connections} />}
    </div>
  );
}

/** The promise, and what it sounds like: the questions look like the messages in our own chat. */
function Hero() {
  const { t } = useI18n();
  return (
    <Card
      className="grid grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] items-center gap-x-8 gap-y-6 border-dark bg-dark p-8 text-white max-[721px]:grid-cols-1 max-[721px]:gap-4 max-[721px]:px-[18px] max-[721px]:py-5 max-sm:gap-2.5 max-sm:px-3.5 max-sm:py-3"
      aria-labelledby="mcp-hero"
    >
      <div>
        <h2 id="mcp-hero" className="text-[clamp(22px,2.4vw,30px)] leading-[1.2] font-bold tracking-[-0.02em] text-balance max-sm:text-[17px]">
          {t("mcp.hero.title")}
        </h2>
        <p className="mt-3 max-w-[44ch] text-[#cbd5e1] max-sm:mt-1.5 max-sm:text-ui">{t("mcp.hero.body")}</p>
      </div>
      {/* The same shape as the person's messages on the Chat page. One example is enough on a phone. */}
      <ul className="flex flex-col items-end gap-2.5" aria-label={t("mcp.hero.examples")}>
        {(["ex1", "ex2", "ex3"] as const).map((key) => (
          <li
            key={key}
            className="max-w-full rounded-[16px_16px_4px_16px] bg-brand-soft px-3.5 py-2.5 text-sm text-foreground min-[721px]:nth-2:mr-5 max-[721px]:not-first:hidden max-sm:px-3 max-sm:py-[7px] max-sm:text-ui"
          >
            {t(`mcp.hero.${key}`)}
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** The rest, collapsed, with a search box: the list is long. */
function MoreAssistants({ card, open }: { card: (info: AssistantInfo) => ReactNode; open: boolean }) {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const wanted = query.trim().toLowerCase();
  const found = ASSISTANTS.filter((info) => !info.main && info.name.toLowerCase().includes(wanted));
  return (
    <Collapsible defaultOpen={open}>
      <Card as="div" className="py-4">
        <CollapsibleTrigger className="group/others flex w-full cursor-pointer items-center gap-1.5 text-left text-[15px] font-semibold">
          <ChevronRightIcon aria-hidden="true" className="size-4 flex-none group-data-[state=open]/others:rotate-90" />
          {t("mcp.others")}
        </CollapsibleTrigger>
      </Card>
      <CollapsibleContent>
        <Input type="search" className="my-3.5 max-w-[360px]" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t("mcp.search")} aria-label={t("mcp.search")} />
        <ul className={grid}>{found.map(card)}</ul>
        <p className={cn(sub, "mx-1 mt-3 empty:hidden")} role="status">
          {found.length ? "" : t("mcp.search.none")}
        </p>
        <p className={cn(sub, "mx-1 mt-3")}>{t("mcp.others.cannot")}</p>
      </CollapsibleContent>
    </Collapsible>
  );
}

interface CardProps {
  info: AssistantInfo;
  url: string;
  chatgptPlugin?: string | null;
  unreachable: boolean;
  signedIn: boolean;
  connected: boolean;
}

function AssistantCard({ info, url, chatgptPlugin, unreachable, signedIn, connected }: CardProps) {
  const { t } = useI18n();
  const { id, name } = info;
  return (
    <Card as="li" className={cn("flex flex-col gap-3 max-sm:p-3.5", connected && "border-primary")}>
      <div className="flex flex-wrap items-start gap-3">
        <BrandMark assistant={id} />
        <div className="min-w-0 flex-[1_1_160px]">
          <h3 className="text-base font-bold text-balance">{name}</h3>
          <p className={cn(sub, "mt-0.5")}>{t(`mcp.desc.${id}`)}</p>
        </div>
        {connected && <Badge variant="good">✓ {t("mcp.connected")}</Badge>}
      </div>
      {unreachable ? (
        <p className={noticeBox}>{t("mcp.local", { name })}</p>
      ) : !signedIn ? (
        <Button asChild variant="default" className="mt-auto min-h-11 text-center text-sm whitespace-normal">
          <Link href={SIGN_IN} aria-label={`${t("mcp.action.signIn")}: ${name}`}>
            {t("mcp.action.signIn")}
          </Link>
        </Button>
      ) : (
        <AssistantAction assistant={id} url={url} chatgptPlugin={chatgptPlugin} quiet={connected} />
      )}
    </Card>
  );
}

function Connections({ connections }: { connections: Connection[] }) {
  const { t, lang } = useI18n();
  const router = useRouter();
  const [confirming, setConfirming] = useState<string | null>(null);
  const [cancelled, setCancelled] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const title = useRef<HTMLHeadingElement>(null);
  const date = (time: number) => new Date(time).toLocaleDateString(LANG_LOCALE[lang]);

  const revoke = async (id: string) => {
    setBusy(true);
    setFailed(false);
    try {
      const response = await fetch("/api/connections", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
      });
      if (!response.ok) return setFailed(true);
      setConfirming(null);
      // The pressed button disappears with its row; keep the keyboard's place in the list.
      title.current?.focus();
      router.refresh();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card aria-labelledby="mcp-list">
      <h2 id="mcp-list" ref={title} tabIndex={-1} className="text-title font-semibold">
        {t("mcp.list.title")}
      </h2>
      <ul>
        {connections.map((item) => (
          <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 border-t border-line-soft py-2.5 last:pb-0">
            <div className="min-w-0 flex-[1_1_240px]">
              <strong>
                <bdi>{item.name}</bdi>
              </strong>
              <span className={cn(sub, "block")} suppressHydrationWarning>
                {[
                  t(`mcp.list.${item.kind}`),
                  t(`mcp.access.${item.access}`),
                  t("mcp.list.created", { date: date(item.createdAt) }),
                  item.lastUsedAt ? t("mcp.list.used", { date: date(item.lastUsedAt) }) : t("mcp.list.unused"),
                ].join(" · ")}
              </span>
            </div>
            {confirming === item.id ? (
              <div className="flex flex-wrap items-center gap-2 text-ui" role="group" aria-label={t("mcp.list.question")}>
                <span>{t("mcp.list.question")}</span>
                <Button className="min-h-9 border-bad text-bad" disabled={busy} onClick={() => revoke(item.id)}>
                  {t("mcp.list.confirm")}
                </Button>
                {/* Takes the focus, so that a second Enter never disconnects by accident. */}
                <Button
                  className="min-h-9"
                  autoFocus
                  onClick={() => {
                    setCancelled(item.id);
                    setConfirming(null);
                  }}
                >
                  {t("mcp.list.cancel")}
                </Button>
              </div>
            ) : (
              <Button className="min-h-9" autoFocus={cancelled === item.id} aria-label={`${t("mcp.list.revoke")}: ${item.name}`} onClick={() => setConfirming(item.id)}>
                {t("mcp.list.revoke")}
              </Button>
            )}
          </li>
        ))}
      </ul>
      {failed && (
        <p className="text-bad" role="alert">
          {t("mcp.list.error")}
        </p>
      )}
    </Card>
  );
}

function Developers({ url, connections }: { url: string; connections: Connection[] }) {
  const { t } = useI18n();
  const [token, setToken] = useState<{ id: string; token: string } | null>(null);
  // A token that was just revoked must disappear from the commands too.
  const secret = token && connections.some((item) => item.id === token.id) ? token.token : null;
  const shown = secret ?? "TOKEN";
  return (
    <Card as="div">
      <Collapsible>
        <CollapsibleTrigger className="group/dev flex w-full cursor-pointer flex-wrap items-center gap-x-2.5 gap-y-1 text-left">
          <ChevronRightIcon aria-hidden="true" className="size-4 flex-none group-data-[state=open]/dev:rotate-90" />
          <span className="text-[15px] font-semibold">{t("mcp.dev.title")}</span>
          <span className={sub}>{t("mcp.dev.hint")}</span>
        </CollapsibleTrigger>
        {/* Kept mounted: a token just made must survive closing the section. */}
        <CollapsibleContent forceMount className="flex flex-col gap-2 data-[state=closed]:hidden">
          <h3 className="mt-4 text-sm font-bold">{t("mcp.url")}</h3>
          <CopyBlock text={url} label={t("mcp.url")} />

          <h3 className="mt-4 text-sm font-bold">{t("mcp.token.title")}</h3>
          <p className={sub}>{t("mcp.token.hint")}</p>
          <NewToken token={secret} onCreated={setToken} />
          <p>{t("mcp.other.token")}</p>
          <CopyBlock text={`claude mcp add --scope user --transport http ${SERVER} ${url} --header "Authorization: Bearer ${shown}"`} label="Claude Code" />
          <CopyBlock text={`[mcp_servers.${SERVER}]\nurl = "${url}"\nhttp_headers = { Authorization = "Bearer ${shown}" }`} label="~/.codex/config.toml" />
          <CopyBlock text={`Authorization: Bearer ${shown}`} label="Authorization" />

          <h3 className="mt-4 text-sm font-bold">{t("mcp.dev.other")}</h3>
          <p>{t("mcp.other.oauth")}</p>
        </CollapsibleContent>
      </Collapsible>
    </Card>
  );
}

function NewToken({ token, onCreated }: { token: string | null; onCreated: (created: { id: string; token: string }) => void }) {
  const { t, lang } = useI18n();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/connections", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ label: form.get("label"), access: form.get("access"), lang }),
      });
      if (!response.ok) {
        setError(response.status === 409 ? "mcp.token.too_many" : "mcp.token.error");
        return;
      }
      onCreated((await response.json()) as { id: string; token: string });
      router.refresh();
    } catch {
      setError("mcp.token.error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <form onSubmit={submit} className="flex flex-col items-start gap-2.5 py-1">
        <Field label={t("mcp.token.name")} className="w-full max-w-[360px]">
          <input className={inFieldInput} type="text" name="label" maxLength={80} required />
        </Field>
        <AccessOptions levels={ACCESS_LEVELS} selected="read" />
        <Button type="submit" variant="default" disabled={busy}>
          {t("mcp.token.create")}
        </Button>
      </form>
      {error && (
        <p className="text-bad" role="alert">
          {t(error)}
        </p>
      )}
      {token && (
        <div role="status" className="flex flex-col gap-2">
          <p className={noticeBox}>{t("mcp.token.once")}</p>
          <CopyBlock text={token} />
        </div>
      )}
    </>
  );
}
