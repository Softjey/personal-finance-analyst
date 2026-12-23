import { afterEach, expect, it, vi } from "vitest";
import { checkAiSetup } from "./startup";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

it("stops the server on a budget that cannot be enforced", () => {
  vi.stubEnv("AI_API_KEY", "k");
  vi.stubEnv("AI_MODEL", "mystery");
  vi.stubEnv("AI_DAILY_BUDGET_USD", "5");
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const exit = vi.spyOn(process, "exit").mockImplementation(() => {
    throw new Error("exit");
  });
  expect(() => checkAiSetup()).toThrow("exit");
  expect(exit).toHaveBeenCalledWith(1);
  expect(log.mock.calls[0][0]).toMatch(/price of AI_MODEL "mystery" is unknown/);
});
