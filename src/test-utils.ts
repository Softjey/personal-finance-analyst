import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { closeAll } from "@/lib/db";

/** Points DATA_DIR at a fresh temporary folder; call the result to remove it. */
export const useTempDataDir = (): { dir: string; cleanup: () => void } => {
  const dir = mkdtempSync(path.join(tmpdir(), "aba-test-"));
  process.env.DATA_DIR = dir;
  return {
    dir,
    cleanup: () => {
      closeAll();
      rmSync(dir, { recursive: true, force: true });
    },
  };
};
