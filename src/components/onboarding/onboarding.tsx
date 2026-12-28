"use client";

/**
 * The first sign-in. The step is saved on the server, so it resumes anywhere; the screens watch for
 * what happens elsewhere (an assistant connects, data arrives) and move on by themselves.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ConnectDialog } from "@/components/assistant/connect-dialog";
import { adoptUploads, useChatStore } from "@/components/chat/store";
import { chatHref } from "@/components/shared/assistant-choices";
import { BankDialog } from "@/components/start-import/bank-dialog";
import { useI18n } from "@/lib/i18n-context";
import type { AssistantId } from "@/lib/oauth/assistants";
import type { Onboarding as Saved } from "@/lib/onboarding/state";
import { STEPS, type Pick, type Step } from "@/lib/onboarding/steps";
import type { OnboardingStatus } from "@/lib/onboarding/types";
import { useOpenParam, useQueryPatch } from "@/lib/use-query-state";
import { AssistantStep, BanksStep, BusinessStep, CurrencyStep } from "./questions";
import { StatementStep } from "./statement-step";
import { TourStep } from "./tour-step";

const POLL_MS = 4000;
const BY_LANG = { uk: "UAH", pl: "PLN", en: "EUR" } as const;

export interface OnboardingProps {
  saved: Saved & { step: Step };
  currency: string | null;
  fallbackCurrency: string;
  business: boolean;
  initialStatus: OnboardingStatus;
  languages: string[];
  server: { url: string; publicUrl: boolean; chatgptPlugin: string | null };
}

/** Read again while the page is open: an assistant may be working in another tab. */
function useStatus(initial: OnboardingStatus) {
  const [status, setStatus] = useState(initial);
  useEffect(() => {
    const tick = async () => {
      if (document.hidden) return;
      const response = await fetch("/api/onboarding").catch(() => null);
      const next = response?.ok ? ((await response.json().catch(() => null)) as OnboardingStatus | null) : null;
      if (next) setStatus(next);
    };
    const timer = window.setInterval(() => void tick(), POLL_MS);
    const shown = () => void tick();
    document.addEventListener("visibilitychange", shown);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", shown);
    };
  }, []);
  return status;
}

export function Onboarding({ saved, initialStatus, languages, server, fallbackCurrency, ...initial }: OnboardingProps) {
  const { t, lang } = useI18n();
  const router = useRouter();
  const patch = useQueryPatch();
  const connect = useOpenParam("connect");
  const bank = useOpenParam("bank");
  const status = useStatus(initialStatus);
  const { files } = useChatStore();

  const [step, setStep] = useState(saved.step);
  const [pick, setPick] = useState<Pick | null>(saved.assistant);
  const [banks, setBanks] = useState(saved.banks);
  const [business, setBusiness] = useState(initial.business);
  const [chosenCurrency, setCurrency] = useState(initial.currency);
  const [waiting, setWaiting] = useState(false);
  const [failed, setFailed] = useState(false);
  const leaving = useRef(false);

  const save = useCallback(async (next: Step | "done", answers: Record<string, unknown> = {}) => {
    const response = await fetch("/api/onboarding", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ step: next, ...answers }),
    }).catch(() => null);
    setFailed(!response?.ok);
    if (!response?.ok) return false;
    if (next !== "done") {
      setStep(next);
      window.scrollTo(0, 0);
    }
    return true;
  }, []);

  const back = () => void save(STEPS[STEPS.indexOf(step) - 1]);

  /** Ends the first sign-in and goes into the app. */
  const finish = useCallback(
    async (href = "/") => {
      if (leaving.current) return;
      leaving.current = true;
      if (await save("done")) router.replace(href);
      else leaving.current = false;
    },
    [router, save]
  );
  const toChat = useCallback(() => {
    adoptUploads(status.uploads);
    void finish(chatHref(t("ob.statement.request")));
  }, [finish, status.uploads, t]);

  // A connection that appears while the assistant screen is open moves it on.
  const grants = useRef(initialStatus.connections.length);
  useEffect(() => {
    const more = status.connections.length > grants.current;
    grants.current = status.connections.length;
    if (more && step === "assistant") {
      patch({ connect: null }, "replace");
      void save("tour");
    }
  }, [status.connections, step, patch, save]);

  // Data that arrived, from whichever assistant, ends the wait.
  useEffect(() => {
    if (step === "statement" && status.hasData) void finish();
  }, [step, status.hasData, finish]);

  // Files picked on the last screen go to our chat, once all of them have arrived.
  const sent = files.length > 0 && files.every((file) => file.status === "done");
  useEffect(() => {
    if (step === "statement" && sent) toChat();
  }, [step, sent, toChat]);

  const known = status.connections.filter((id): id is AssistantId => id !== null);
  const isConnected = (choice: Pick) => (choice === "other" ? status.connections.length > 0 : known.includes(choice as AssistantId));
  const own = known.find((id) => id === pick) ?? known[0] ?? (status.connections.length ? "unknown" : null);
  const currency = chosenCurrency ?? BY_LANG[lang];

  return (
    <>
      {step === "currency" && (
        <CurrencyStep
          initial={currency}
          onNext={(value) => {
            setCurrency(value);
            void save("banks", { displayCurrency: value });
          }}
          onSkip={() => void save("banks")}
        />
      )}
      {step === "banks" && (
        <BanksStep
          initial={banks}
          onNext={(value) => {
            setBanks(value);
            void save("business", { banks: value });
          }}
          onSkip={() => void save("business")}
          onBack={back}
        />
      )}
      {step === "business" && (
        <BusinessStep
          initial={business}
          onNext={(value) => {
            setBusiness(value);
            void save("assistant", { hasBusiness: value });
          }}
          onSkip={() => void save("assistant")}
          onBack={back}
        />
      )}
      {step === "assistant" && (
        <AssistantStep
          initial={pick}
          connected={isConnected}
          waiting={waiting}
          onConnect={(choice) => {
            setPick(choice);
            setWaiting(true);
            void save("assistant", { assistant: choice });
            connect.open(choice === "other" ? "all" : choice);
          }}
          onNext={(choice) => {
            setPick(choice);
            void save("tour", { assistant: choice });
          }}
          onBack={back}
        />
      )}
      {step === "tour" && <TourStep currency={chosenCurrency ?? fallbackCurrency} onNext={() => void save("statement")} />}
      {step === "statement" && (
        <StatementStep
          assistant={own}
          banks={banks}
          business={business}
          waiting={files.length ? 0 : status.uploads.length}
          onBanks={bank.open}
          onContinue={toChat}
          onConnect={() => void save("assistant")}
          onFinish={() => void finish()}
        />
      )}
      {failed && (
        <p role="alert" className="fixed inset-x-4 bottom-4 mx-auto max-w-[560px] rounded-xl bg-bad-soft px-4 py-3 text-center text-sm text-bad">
          {t("ob.failed")}
        </p>
      )}
      <ConnectDialog
        view={step === "assistant" ? connect.id : null}
        onPick={connect.open}
        onBack={connect.close}
        onClose={() => patch({ connect: null }, "replace")}
        connected={new Set(known)}
        {...server}
      />
      <BankDialog selected={step === "statement" ? bank.id : null} languages={languages} onSelect={(id) => patch({ bank: id }, "replace")} onClose={bank.close} />
    </>
  );
}
