import type { AssistantId } from "@/lib/oauth/assistants";
import { cn } from "@/lib/utils";
import antigravity from "./logos/antigravity.svg";
import chatgpt from "./logos/chatgpt.svg";
import claudeCode from "./logos/claude-code.svg";
import claude from "./logos/claude.svg";
import codex from "./logos/codex.svg";
import cursor from "./logos/cursor.svg";
import devin from "./logos/devin.svg";
import geminiCli from "./logos/gemini-cli.svg";
import gemini from "./logos/gemini.svg";
import goose from "./logos/goose.svg";
import grok from "./logos/grok.svg";
import jetbrains from "./logos/jetbrains.svg";
import kiro from "./logos/kiro.svg";
import lmstudio from "./logos/lmstudio.svg";
import mistral from "./logos/mistral.svg";
import perplexity from "./logos/perplexity.svg";
import raycast from "./logos/raycast.svg";
import vscode from "./logos/vscode.svg";
import zed from "./logos/zed.svg";

/** The companies' logos, used only to identify their assistants. Sources and licences: logos/README.md. */
const LOGOS: Record<AssistantId, { src: string }> = {
  chatgpt,
  claude,
  gemini,
  grok,
  perplexity,
  mistral,
  "claude-code": claudeCode,
  codex,
  cursor,
  vscode,
  "gemini-cli": geminiCli,
  antigravity,
  kiro,
  lmstudio,
  goose,
  raycast,
  zed,
  jetbrains,
  devin,
};

export function BrandMark({ assistant, className }: { assistant: AssistantId; className?: string }) {
  // Always on white: several logos are black, and none may be recoloured.
  return (
    <span className={cn("grid size-10 flex-none place-items-center rounded-[11px] border bg-white", className)} aria-hidden="true">
      {/* eslint-disable-next-line @next/next/no-img-element -- a small static SVG, nothing to optimise */}
      <img className="size-3/5 object-contain" src={LOGOS[assistant].src} alt="" />
    </span>
  );
}
