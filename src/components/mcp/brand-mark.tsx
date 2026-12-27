import type { ReactNode } from "react";
import type { AssistantId } from "@/lib/oauth/assistants";
import { cn } from "@/lib/utils";

const letters = (text: string): ReactNode => (
  <text x="12" y="16.5" textAnchor="middle" fontSize={text.length > 1 ? 11 : 14} fontWeight="700" fill="currentColor" stroke="none">
    {text}
  </text>
);

/** Small drawings that help tell the cards apart. They are our own, not the companies' logo files. */
const MARKS: Record<AssistantId, { background: string; drawing: ReactNode }> = {
  gemini: { background: "#1a5fd0", drawing: letters("G") },
  grok: { background: "#000000", drawing: letters("Gk") },
  perplexity: { background: "#126e7a", drawing: letters("P") },
  mistral: { background: "#e8590c", drawing: letters("M") },
  "gemini-cli": { background: "#1e293b", drawing: letters(">G") },
  antigravity: { background: "#6d28d9", drawing: letters("A") },
  kiro: { background: "#7c3aed", drawing: letters("K") },
  lmstudio: { background: "#4338ca", drawing: letters("LM") },
  goose: { background: "#3f3f46", drawing: letters("Go") },
  raycast: { background: "#c2303a", drawing: letters("R") },
  zed: { background: "#1d4ed8", drawing: letters("Z") },
  jetbrains: { background: "#171717", drawing: letters("JB") },
  devin: { background: "#0f766e", drawing: letters("D") },
  claude: {
    background: "#d97757",
    drawing: <path d="M12 3v18M3 12h18M5.6 5.6l12.8 12.8M18.4 5.6 5.6 18.4" strokeWidth="2.4" />,
  },
  chatgpt: {
    background: "#0f172a",
    drawing: (
      <>
        <path d="M12 3.5 19.4 7.8v8.4L12 20.5l-7.4-4.3V7.8z" />
        <path d="M12 3.5v5M19.4 7.8 15 10.3M19.4 16.2 15 13.7M12 20.5v-5M4.6 16.2 9 13.7M4.6 7.8 9 10.3" />
        <path d="M12 8.5l3 1.8v3.4l-3 1.8-3-1.8v-3.4z" />
      </>
    ),
  },
  "claude-code": {
    background: "#1f1b18",
    drawing: (
      <>
        <path d="M5 7l5 5-5 5" stroke="#e8987a" strokeWidth="2.4" />
        <path d="M12.5 17H19" stroke="#e8987a" strokeWidth="2.4" />
      </>
    ),
  },
  codex: {
    background: "#4f46e5",
    drawing: (
      <>
        <path d="M7.5 18.5a4.5 4.5 0 0 1-1-8.9 5.5 5.5 0 0 1 10.6-1.2 5 5 0 0 1-.6 10.1z" />
        <path d="M8.5 11.5l2 2-2 2M12.5 15.5h3" />
      </>
    ),
  },
  cursor: {
    background: "#18181b",
    drawing: (
      <>
        <path d="M12 3.5 19.4 7.8v8.4L12 20.5l-7.4-4.3V7.8z" />
        <path d="M4.6 7.8 19.4 7.8 12 20.5V12z" fill="currentColor" stroke="none" />
      </>
    ),
  },
  vscode: {
    background: "#0969b8",
    drawing: <path d="M16.5 3.8 20 5.5v13l-3.5 1.7L8 12zM16.5 3.8v16.4M4 9l4 3-4 3M8 12l8.5-8.2" />,
  },
};

export function BrandMark({ assistant, className }: { assistant: AssistantId; className?: string }) {
  const { background, drawing } = MARKS[assistant];
  return (
    <span className={cn("grid size-10 flex-none place-items-center rounded-[11px] text-white", className)} style={{ background }} aria-hidden="true">
      <svg className="size-3/5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
        {drawing}
      </svg>
    </span>
  );
}
