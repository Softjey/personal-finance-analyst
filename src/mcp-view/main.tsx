/**
 * The MCP app (`ui://`): one chart from a tool result, and the button that pins it. Built into a single
 * self-contained page by `scripts/build-mcp-view.mjs`: the host's default policy lets it load nothing.
 */
import { App } from "@modelcontextprotocol/ext-apps";
import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { ChartFrame } from "@/components/charts-ai/chart-frame";
import type { ChartViewContent } from "@/lib/charts/view-content";
import { STRINGS } from "./strings";

const app = new App({ name: "my-finance-chart", version: "1.0.0" }, {});

function View() {
  const [content, setContent] = useState<ChartViewContent | null>(null);
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [pinning, setPinning] = useState<"idle" | "busy" | "done" | "failed">("idle");

  useEffect(() => {
    app.ontoolresult = (result) => {
      const next = result.structuredContent as unknown as ChartViewContent | undefined;
      if (next?.view !== "chart") return;
      setContent(next);
      setPinning("idle");
    };
    app.onhostcontextchanged = (context) => context.theme && setTheme(context.theme);
    app.onteardown = async () => ({});
    void app.connect().then(() => setTheme(app.getHostContext()?.theme ?? "light"));
  }, []);

  const lang = content?.lang ?? (navigator.language.startsWith("uk") ? "uk" : navigator.language.startsWith("pl") ? "pl" : "en");
  const text = STRINGS[lang];
  if (!content) return <p>{text.empty}</p>;

  const pin = async () => {
    setPinning("busy");
    try {
      // A saved chart is added to the page; a preview is saved first.
      const result = content.id
        ? await app.callServerTool({ name: "arrange_dashboard", arguments: { changes: [{ op: "add", id: content.id }] } })
        : await app.callServerTool({ name: "save_chart", arguments: { ...content.draft, pin: true } });
      const failed = result.isError || (result.structuredContent as { ok?: boolean } | undefined)?.ok === false;
      setPinning(failed ? "failed" : "done");
    } catch {
      setPinning("failed");
    }
  };

  return (
    <main className={theme}>
      <h1>{content.title}</h1>
      {content.currency && <p className="sub">{content.currency}</p>}
      {content.tree ? (
        <ChartFrame tree={content.tree} title={content.title} theme={theme} />
      ) : (
        <p className="error">
          {text.broken}: {content.error}
        </p>
      )}
      {content.tree && (content.onPage || pinning === "done") ? (
        <p className="sub" role="status">
          ✓ {text.added}
        </p>
      ) : (
        content.tree && (
          <button type="button" onClick={pin} disabled={pinning === "busy"}>
            {pinning === "busy" ? text.adding : text.add}
          </button>
        )
      )}
      {pinning === "failed" && (
        <p className="error" role="alert">
          {text.failed}
        </p>
      )}
    </main>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <View />
  </StrictMode>
);
