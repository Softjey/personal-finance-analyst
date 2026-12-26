/** One turn of the chat: checks, history, the agent loop and saving what it produced. */
import { ACCESS_LEVELS } from "@/lib/oauth/types";
import { LANGS } from "@/lib/i18n/detect";
import { createHash, randomUUID } from "node:crypto";
import {
  consumeStream,
  createUIMessageStreamResponse,
  isStepCount,
  isToolUIPart,
  streamText,
  toUIMessageStream,
  type LanguageModel,
  type ModelMessage,
  RetryError,
  type UIMessage,
  type UIMessageChunk,
} from "ai";
import { z } from "zod";
import type { ToolContext } from "@/lib/agent/types";
import { AllowanceError, aiConfig, clientIp, getAllowance, getMeteredModel, MIN_REQUEST, limitByIp, rateLimit, tooManyRequests } from "@/lib/ai";
import { requireAccountId, requireSameOrigin } from "@/lib/auth";
import { diskLow } from "@/lib/http/guard";
import { listUploads } from "@/lib/import/service";
import { readBody } from "@/lib/oauth/http";
import { historySize, modelHistory, type StoredMessage } from "./history";
import { dateNote, importGuidance, systemPrompt } from "./prompt";
import { addAnswer, addUserMessage, findChat, isDeletedChat, loadMessages } from "./store";
import { chatTools, toolsSignature } from "./tools";

export const CHAT_LIMITS = {
  textChars: 4000,
  bodyChars: 100_000,
  turns: 60,
  historyChars: 300_000,
  uploads: 30,
  /** Model calls per turn; an import needs several per new file layout. */
  steps: 12,
  importSteps: 30,
  runMs: 6 * 60 * 1000,
  /** Answers one user can have running at once. */
  parallel: 2,
  perUser: { limit: 30, windowMs: 10 * 60 * 1000 },
  perIp: { limit: 90, windowMs: 10 * 60 * 1000 },
};

/** Anthropic drops old tool results once a prompt is large, without invalidating thinking. */
const CONTEXT_EDITS = {
  edits: [
    {
      type: "clear_tool_uses_20250919" as const,
      trigger: { type: "input_tokens" as const, value: 40_000 },
      keep: { type: "tool_uses" as const, value: 6 },
      clearAtLeast: { type: "input_tokens" as const, value: 10_000 },
      // Their results are short and hold the draft id.
      excludeTools: ["build_import_draft", "add_import_transactions"],
    },
  ],
};

const id = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);

export const chatRequestSchema = z.object({
  chatId: id,
  lang: z.enum(LANGS),
  message: z.object({
    id,
    role: z.literal("user"),
    parts: z.array(z.object({ type: z.literal("text"), text: z.string() })).max(10).default([]),
    metadata: z
      .object({ uploads: z.array(z.object({ id: z.string().max(80), name: z.string().max(300) })).max(CHAT_LIMITS.uploads).optional() })
      .optional(),
  }),
});

const fail = (error: string, status: number, details?: object): Response => Response.json({ error, ...details }, { status });

/** Stream and pre-stream names of what stopped the model. Never the provider's own text. */
export const errorCode = (error: unknown): "ai_off" | "allowance_used" | "budget_used" | "ai_failed" => {
  if (RetryError.isInstance(error)) return errorCode(error.lastError);
  if (!(error instanceof AllowanceError)) return "ai_failed";
  if (error.reason === "not_configured") return "ai_off";
  return error.reason === "user_limit" || error.reason === "ip_limit" ? "allowance_used" : "budget_used";
};

const logFailure = (error: unknown): void => {
  if (error instanceof AllowanceError) return;
  const status = (error as { statusCode?: unknown } | null)?.statusCode;
  console.error("chat failed:", error instanceof Error ? error.name : "unknown", typeof status === "number" ? status : "");
};

// Survives dev-mode reloads. One process, so this is enough to keep two answers out of one chat.
const running = ((globalThis as { __chatRuns?: Map<string, number> }).__chatRuns ??= new Map<string, number>());

const claim = (userId: string, chatId: string): (() => void) | null => {
  const now = Date.now();
  for (const [key, until] of running) if (until <= now) running.delete(key);
  const key = `${userId}:${chatId}`;
  const own = [...running.keys()].filter((item) => item.startsWith(`${userId}:`)).length;
  if (running.has(key) || own >= CHAT_LIMITS.parallel) return null;
  running.set(key, now + CHAT_LIMITS.runMs + 60_000);
  return () => void running.delete(key);
};

const day = (time: number): string => new Date(time).toISOString().slice(0, 10);

const clip = (text: string, length: number): string => {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length > length ? `${line.slice(0, length - 1)}…` : line;
};

/** Only finished parts are kept: an unfinished tool call would show as running for ever. */
const finished = (message: UIMessage): UIMessage => ({
  ...message,
  parts: message.parts.flatMap<UIMessage["parts"][number]>((part) => {
    if (isToolUIPart(part)) return part.state === "output-available" || part.state === "output-error" ? [part] : [];
    return part.type === "text" ? [{ ...part, state: "done" as const }] : [part];
  }),
});

/**
 * The browser always learns how a turn ended: a connection to the provider that breaks, an answer
 * that was cut off and a turn that produced nothing to show all become an error part.
 */
const reportFailures = (source: ReadableStream<UIMessageChunk>): ReadableStream<UIMessageChunk> => {
  const reader = source.getReader();
  let failed = false;
  let shown = false;
  return new ReadableStream<UIMessageChunk>({
    async pull(controller) {
      try {
        const { done, value } = await reader.read();
        if (done) return controller.close();
        if (value.type === "error") failed = true;
        // The run's own time limit; a browser that left does not read this.
        else if (value.type === "abort" && !failed) controller.enqueue({ type: "error", errorText: "ai_failed" });
        else if (value.type === "text-delta" || value.type.startsWith("tool-")) shown = true;
        else if (value.type === "finish" && !failed && (value.finishReason !== "stop" || !shown)) {
          controller.enqueue({ type: "error", errorText: "ai_failed" });
        }
        controller.enqueue(value);
      } catch (error) {
        logFailure(error);
        controller.enqueue({ type: "error", errorText: errorCode(error) });
        controller.close();
      }
    },
    cancel: (reason) => reader.cancel(reason),
  });
};

export interface ChatOptions {
  /** Tests only; otherwise the configured, metered model. */
  model?: (who: { userId: string; ip: string | null }) => LanguageModel | null;
}

export const handleChat = async (request: Request, options: ChatOptions = {}): Promise<Response> => {
  const forbidden = requireSameOrigin(request);
  if (forbidden) return forbidden;
  const limited = limitByIp(request, "chat", CHAT_LIMITS.perIp.limit, CHAT_LIMITS.perIp.windowMs);
  if (limited) return limited;
  const userId = await requireAccountId();
  if (userId instanceof Response) return userId;
  // Read with a cap: the framework does not limit request bodies.
  const raw = await readBody(request, CHAT_LIMITS.bodyChars * 4).catch(() => "");
  if (raw === null || raw.length > CHAT_LIMITS.bodyChars) return fail("too_long", 413);
  if (!aiConfig().model) return fail("ai_off", 503);
  if (diskLow()) return fail("busy", 503);
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return fail("invalid_body", 400);
  }
  const body = chatRequestSchema.safeParse(json);
  if (!body.success) return fail("invalid_body", 400);
  const { chatId, lang, message } = body.data;
  const text = message.parts.map((part) => part.text).join("\n").trim();
  if (text.length > CHAT_LIMITS.textChars) return fail("too_long", 413);

  let release: (() => void) | null = null;
  try {
    const rate = rateLimit(`chat:${userId}`, CHAT_LIMITS.perUser.limit, CHAT_LIMITS.perUser.windowMs, { userId });
    if (!rate.ok) return tooManyRequests(rate.retryAfterMs);
    const ip = clientIp(request);
    const allowance = getAllowance(userId, { ip, request: MIN_REQUEST });
    if (!allowance.available) {
      const code = errorCode(new AllowanceError(allowance.reason!, allowance.resetsAt));
      const resetsAt = allowance.resetsAt === null ? null : new Date(allowance.resetsAt).toISOString();
      return fail(code, code === "ai_off" ? 503 : 429, code === "ai_off" ? {} : { resetsAt });
    }
    const model = (options.model ?? getMeteredModel)({ userId, ip });
    if (!model) return fail("ai_off", 503);

    release = claim(userId, chatId);
    if (!release) return fail("busy", 409);

    // Names come from our own records; the ids are only those of this user's waiting files.
    const waiting = new Map(listUploads(userId).map((upload) => [upload.id, upload.name]));
    const uploads = [...new Set((message.metadata?.uploads ?? []).map((upload) => upload.id))]
      .filter((uploadId) => waiting.has(uploadId))
      .map((uploadId) => ({ id: uploadId, name: waiting.get(uploadId)! }));
    if (!text && uploads.length === 0) return fail("invalid_body", 400);

    const now = Date.now();
    const chat = findChat(userId, chatId);
    if (!chat && isDeletedChat(userId, chatId)) return fail("chat_deleted", 410);
    let history = chat ? loadMessages(userId, chatId) : [];
    // Sending the last message again (a retry) replaces it and its answer.
    const lastUser = history.findLastIndex((item) => item.ui.role === "user");
    let replaced: string[] = [];
    if (lastUser >= 0 && history[lastUser].ui.id === message.id) {
      replaced = history.slice(lastUser).map((item) => item.rowId);
      history = history.slice(0, lastUser);
    }
    if (history.filter((item) => item.ui.role === "user").length >= CHAT_LIMITS.turns) return fail("too_long", 413);
    if (historySize(history) > CHAT_LIMITS.historyChars) return fail("too_long", 413);

    const chatLang = history[0]?.lang ?? lang;
    const chatDate = day(chat?.createdAt ?? now);
    const content: { type: "text"; text: string }[] = [];
    if (text) content.push({ type: "text", text });
    if (uploads.length) content.push({ type: "text", text: importGuidance(uploads.map((upload) => upload.id)) });
    if (day(now) !== chatDate) content.push({ type: "text", text: dateNote(day(now)) });
    const userMessage: StoredMessage = {
      ui: {
        id: message.id,
        role: "user",
        parts: text ? [{ type: "text", text }] : [],
        ...(uploads.length ? { metadata: { uploads } } : {}),
      },
      model: [{ role: "user", content }],
      ...(history.length === 0 ? { lang } : {}),
    };
    addUserMessage(userId, chatId, {
      title: clip(text || uploads.map((upload) => upload.name).join(", "), 60),
      message: userMessage,
      replaced,
      now,
    });

    const ctx: ToolContext = { userId, source: "chat", scopes: new Set(ACCESS_LEVELS), lang: chatLang };
    const config = aiConfig();
    const system = systemPrompt(chatLang, chatDate);
    const prefix = createHash("sha256")
      .update(JSON.stringify([config.model, system, toolsSignature(ctx)]))
      .digest("hex")
      .slice(0, 16);
    const anthropic = config.provider === "anthropic";
    const tools = chatTools(ctx, { filesTurn: uploads.length > 0 });
    const maxSteps = uploads.length > 0 ? CHAT_LIMITS.importSteps : CHAT_LIMITS.steps;
    const produced: ModelMessage[] = [];
    // The closure keeps the request alive until the end: once it is garbage collected its signal no
    // longer follows the connection, and the model would go on after the browser left.
    const held = { request, release };
    const done = () => {
      held.release();
      held.request = null as never;
    };

    const result = streamText({
      model,
      instructions: system,
      messages: modelHistory([...history, userMessage], { prefix, shorten: !anthropic }),
      tools,
      stopWhen: isStepCount(maxSteps),
      // The last step has to answer rather than start more work.
      prepareStep: ({ stepNumber }) => (stepNumber === maxSteps - 1 ? { toolChoice: "none" as const } : undefined),
      abortSignal: AbortSignal.any([request.signal, AbortSignal.timeout(CHAT_LIMITS.runMs)]),
      providerOptions: anthropic ? { anthropic: { contextManagement: CONTEXT_EDITS } } : undefined,
      onStepEnd: (step) => {
        if (step.finishReason !== "error") produced.push(...step.response.messages);
      },
      onError: ({ error }) => logFailure(error),
    });
    // Runs the loop to the end whatever happens to the response, so usage is settled and saved.
    void result.consumeStream({ onError: () => {} });

    const stream = toUIMessageStream({
      stream: result.stream,
      tools,
      sendReasoning: false,
      generateMessageId: randomUUID,
      onError: (error) => errorCode(error),
      onEnd: ({ responseMessage }) => {
        try {
          const ui = finished(responseMessage);
          if (ui.parts.some((part) => part.type !== "step-start")) {
            addAnswer(userId, chatId, { ui, model: produced, prefix });
          }
        } catch (error) {
          // E.g. the account was deleted meanwhile.
          logFailure(error);
        } finally {
          done();
        }
      },
    });
    release = null;
    return createUIMessageStreamResponse({ stream: reportFailures(stream), consumeSseStream: consumeStream, headers: { "cache-control": "no-store" } });
  } catch (error) {
    logFailure(error);
    return fail("internal", 500);
  } finally {
    release?.();
  }
};
