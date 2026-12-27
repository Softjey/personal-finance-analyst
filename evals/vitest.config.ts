// Tests of the graders and the runner themselves: `npm run test:evals`. Not part of `npm test`.
import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  root: path.resolve(import.meta.dirname, ".."),
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "../src") } },
  test: { include: ["evals/test/**/*.test.ts"], testTimeout: 120_000 },
});
