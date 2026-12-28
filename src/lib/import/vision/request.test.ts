import { createAnthropic } from "@ai-sdk/anthropic";
import { afterEach, beforeEach, expect, it } from "vitest";
import { createUser } from "@/lib/auth/session";
import { useTempDataDir } from "@/test-utils";
import { buildJpeg, buildPng } from "./fixtures";
import { pictureOf, readPicture, scanOf } from "./read";

let temp: ReturnType<typeof useTempDataDir>;
beforeEach(() => {
  temp = useTempDataDir();
});
afterEach(() => temp.cleanup());

/** The Messages API request, caught before it leaves. */
const sent = async (source: NonNullable<ReturnType<typeof pictureOf>>) => {
  let body: Record<string, unknown> = {};
  const answer = {
    isStatement: true,
    accounts: [{ number: null, name: null, currency: "EUR", currencyShown: true, openingBalance: null, closingBalance: null }],
    rows: [
      { account: 0, date: "2026-03-13", dateText: "13.03.2026", amount: -1, directionShown: true, description: "Test", counterparty: null, balanceAfter: null },
    ],
    unreadable: [],
  };
  const model = createAnthropic({
    apiKey: "test",
    fetch: async (_, init) => {
      body = JSON.parse(String(init?.body));
      return Response.json({
        id: "msg_test",
        type: "message",
        role: "assistant",
        model: "claude-haiku-5-5",
        content: [{ type: "text", text: JSON.stringify(answer) }],
        stop_reason: "end_turn",
        usage: { input_tokens: 10, output_tokens: 10 },
      });
    },
  })("claude-haiku-5-5");
  await readPicture({ userId: createUser(), model }, "x", source);
  return body as {
    messages: { content: { type: string; source?: { media_type: string }; text?: string }[] }[];
    output_config?: { format?: { type: string } };
    max_tokens: number;
    tools?: unknown;
  };
};

it("sends an image block, a note about rotation and a JSON schema", async () => {
  const body = await sent(pictureOf(buildJpeg(400, 300, 6))!);
  expect(body.messages[0].content).toMatchObject([
    { type: "image", source: { type: "base64", media_type: "image/jpeg" } },
    { type: "text", text: expect.stringContaining("90 degrees") },
  ]);
  expect(body.output_config?.format?.type).toBe("json_schema");
  expect(body.tools).toBeUndefined();
  expect((await sent(pictureOf(buildPng(40, 80))!)).max_tokens).toBe(8192);
});

it("sends a scanned PDF as a document block", async () => {
  const body = await sent(scanOf(new TextEncoder().encode("%PDF-1.4"), 2));
  expect(body.messages[0].content[0]).toMatchObject({ type: "document", source: { media_type: "application/pdf" } });
  expect(body.max_tokens).toBe(16_384);
});
