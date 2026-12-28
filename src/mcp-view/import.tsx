/**
 * The MCP app (`ui://`) of the import card, built into one self-contained page like the chart's. It
 * reads and acts only through the server's own app tools.
 */
import { App } from "@modelcontextprotocol/ext-apps";
import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { ImportCard, type Bridge } from "@/components/import-card/import-card";
import "@/components/import-card/card.css";
import type { CardAction, ImportCard as Card } from "@/lib/import/chat/types";
import type { Lang } from "@/lib/i18n/types";

const app = new App({ name: "my-finance-import", version: "1.0.0" }, {});

interface Opened {
  draftId: string;
  revision?: string;
  lang?: Lang;
}

/** Hosts relay `structuredContent`; the text is the same value for those that relay only content. */
const read = <T,>(result: { isError?: boolean; structuredContent?: unknown; content?: unknown }): T => {
  if (result.isError) throw new Error("failed");
  const text = (result.content as { type: string; text?: string }[] | undefined)?.find((item) => item.type === "text")?.text;
  const value = (result.structuredContent ?? (text ? JSON.parse(text) : null)) as ({ ok?: boolean; error?: string } & T) | null;
  if (!value || value.ok === false) throw new Error(value?.error ?? "failed");
  return value;
};

const bridge: Bridge = {
  view: async (draftId) => read<Card>(await app.callServerTool({ name: "import_view", arguments: { draftId } })),
  act: async (action: CardAction) => read<{ card: Card; error?: "changed" }>(await app.callServerTool({ name: "import_action", arguments: { ...action } })),
  context: (text, data) => {
    // Not every host takes it; the server's copy of the selection covers those.
    if (!app.getHostCapabilities()?.updateModelContext) return;
    void app.updateModelContext({ content: text ? [{ type: "text", text }] : [], structuredContent: data }).catch(() => null);
  },
  openDashboard: () => {
    if (origin) void app.openLink({ url: origin }).catch(() => null);
  },
};

/** Where the app is, from the tool result: the page itself has no address. */
let origin = "";

const browserLang = (): Lang => (navigator.language.startsWith("uk") ? "uk" : navigator.language.startsWith("pl") ? "pl" : "en");

function View() {
  const [opened, setOpened] = useState<Opened | null>(null);
  const [final, setFinal] = useState(false);

  useEffect(() => {
    app.ontoolinput = (params) => {
      const draftId = (params.arguments as { draftId?: string } | undefined)?.draftId;
      if (draftId) setOpened((current) => current ?? { draftId });
    };
    app.ontoolresult = (result) => {
      const next = result.structuredContent as (Opened & { view?: string; origin?: string }) | undefined;
      if (next?.view !== "import") return;
      origin = next.origin ?? "";
      setOpened(next);
      setFinal(true);
    };
    const themed = (theme?: string) => document.documentElement.classList.toggle("dark", theme === "dark");
    app.onhostcontextchanged = (context) => themed(context.theme ?? app.getHostContext()?.theme);
    app.onteardown = async () => ({});
    void app.connect().then(() => themed(app.getHostContext()?.theme));
  }, []);

  // Until the result is there the card is being prepared: it reads "reading the transactions".
  if (!opened || !final) return <ImportCard draftId="" lang={browserLang()} bridge={waiting} />;
  return <ImportCard key={opened.draftId} draftId={opened.draftId} born={opened.revision} lang={opened.lang ?? browserLang()} bridge={bridge} />;
}

const waiting: Bridge = { view: () => new Promise<Card>(() => {}), act: () => Promise.reject(new Error("failed")), openDashboard: () => {} };

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <View />
  </StrictMode>
);
