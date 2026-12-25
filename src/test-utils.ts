import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createAccountUser } from "@/lib/auth/users";
import { closeAll } from "@/lib/db";

/** Points DATA_DIR at a fresh temporary folder; call the result to remove it. */
export const useTempDataDir = (): { dir: string; cleanup: () => void } => {
  const dir = mkdtempSync(path.join(tmpdir(), "pfa-test-"));
  process.env.DATA_DIR = dir;
  return {
    dir,
    cleanup: () => {
      closeAll();
      rmSync(dir, { recursive: true, force: true });
    },
  };
};

let accounts = 0;

/** A user with an account (synthetic email), which data routes need. */
export const createAccountId = (email = `user${(accounts += 1)}@example.test`): string => createAccountUser(null, { email });
