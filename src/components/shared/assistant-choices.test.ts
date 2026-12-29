import { describe, expect, it } from "vitest";
import { assistantChoices, connectHref } from "./assistant-choices";

const prompt = "Додай рахунок: готівка";

describe("assistantChoices", () => {
  it("offers our chat when nothing is connected", () => {
    expect(assistantChoices([null], prompt)).toEqual([{ kind: "chat", href: `/chat?q=${encodeURIComponent(prompt)}` }]);
  });

  it("offers every connected assistant once, with the text prefilled where it can be", () => {
    const choices = assistantChoices(["claude", "claude", "chatgpt", "gemini", null], prompt);
    expect(choices.map((choice) => choice.kind)).toEqual(["link", "link", "copy"]);
    expect(choices[0]).toMatchObject({ name: "Claude", href: `claude://claude.ai/new?q=${encodeURIComponent(prompt)}`, newTab: false });
    expect(choices[1]).toMatchObject({ href: `https://chatgpt.com/?q=${encodeURIComponent(prompt)}`, newTab: true });
  });
});

describe("connectHref", () => {
  it("opens the dialog for an account and the public page for a guest", () => {
    expect(connectHref(true)).toBe("/chat?connect=all");
    expect(connectHref(false)).toBe("/connect");
  });
});
