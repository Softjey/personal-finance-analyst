import { describe, expect, it } from "vitest";
import { LANGS, translations } from "@/lib/i18n";
import { ASSISTANTS } from "./catalog";
import { assistantSetup, PROMPT_ASSISTANTS } from "./setup";

const url = "https://finance.test/api/mcp";

describe("the connect dialog", () => {
  it.each(ASSISTANTS.map(({ id }) => id))("always offers %s a manual way, in words that exist", (id) => {
    const setup = assistantSetup(id, { url });
    expect(setup.steps.length).toBeGreaterThan(0);
    for (const lang of LANGS) for (const key of setup.steps) expect(translations[lang][key], key).toBeTruthy();
    expect(setup.block.text).toBeTruthy();
    expect(Boolean(setup.install && setup.open)).toBe(false);
  });

  it("offers a prompt only to programs that can carry it out, with the address in it", () => {
    const offered = ASSISTANTS.filter(({ id }) => assistantSetup(id, { url }).prompt).map(({ id }) => id);
    expect(offered.sort()).toEqual([...PROMPT_ASSISTANTS].sort());
    for (const id of PROMPT_ASSISTANTS) expect(Object.values(assistantSetup(id, { url }).prompt!.params).join()).toContain(url);
    expect(ASSISTANTS.filter((item) => item.cloud).some(({ id }) => offered.includes(id))).toBe(false);
  });

  it("has a button for one click and for opening a page", () => {
    expect(assistantSetup("claude", { url }).install?.href).toContain("claude.ai");
    expect(assistantSetup("grok", { url }).open).toEqual({ href: "https://grok.com/connectors", copy: url });
    for (const id of ["cursor", "lmstudio"] as const) expect(assistantSetup(id, { url })).toMatchObject({ block: { kind: "file", name: "mcp.json" } });
  });
});
