// One worker per file; the parent terminates the thread after the answer.
import { parentPort } from "node:worker_threads";
import { parseFile } from "./parse.ts";
import { ExtractError } from "./types.ts";

parentPort!.once("message", async ({ name, bytes }: { name: string; bytes: Uint8Array }) => {
  try {
    parentPort!.postMessage({ ok: true, file: await parseFile(name, bytes) });
  } catch (error) {
    // Messages of unexpected errors may quote the file, so only the code leaves the thread.
    const known = error instanceof ExtractError ? error : null;
    parentPort!.postMessage({ ok: false, code: known?.code ?? "corrupt", pages: known?.pages });
  }
});
