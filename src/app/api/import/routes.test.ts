import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSession } from "@/lib/auth/session";
import { createAccountId, useTempDataDir } from "@/test-utils";
import { runParser, SERVICE_LIMITS } from "@/lib/import/service";
import { BETA_PARSER, betaCsv } from "@/lib/import/service/test-statements";
import { getUserId } from "@/lib/auth";
import { GET as listDrafts, POST as createDraft } from "./drafts/route";
import { DELETE as discard, GET as readDraft, PATCH as editDraft } from "./drafts/[id]/route";
import { POST as confirm } from "./drafts/[id]/confirm/route";
import { GET as listImports } from "./imports/route";
import { POST as undo } from "./imports/[id]/undo/route";
import { GET as listUploads, POST as upload } from "./uploads/route";

let cookie: string | undefined;
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: () => (cookie ? { value: cookie } : undefined),
    set: (_: string, value: string) => {
      cookie = value;
    },
  }),
  headers: async () => new Headers(),
}));

let temp: ReturnType<typeof useTempDataDir>;
beforeEach(() => {
  temp = useTempDataDir();
  cookie = createSession(createAccountId());
});
afterEach(() => temp.cleanup());

const request = (path: string, method = "GET", body?: BodyInit, origin = "http://app.test") =>
  new Request(`http://app.test/api/import/${path}`, {
    method,
    headers: { host: "app.test", ...(method === "GET" ? {} : { origin }) },
    body,
  });
const params = (id: string) => ({ params: Promise.resolve({ id }) });

const form = (...files: [string, string][]) => {
  const data = new FormData();
  for (const [name, text] of files) data.append("files", new File([text], name));
  return data;
};
const rows = [{ date: "2026-01-07", description: "Netflix", amount: -43 }];

describe("import routes", () => {
  it("go from upload to undo", async () => {
    const uploaded = await (await upload(request("uploads", "POST", form(["a.csv", betaCsv(rows, 100)], ["b.pdf", "%PDF-1.4 x"])))).json();
    expect(uploaded.files.map((file: { ok: boolean; error?: string }) => file.error ?? file.ok)).toEqual([true, "corrupt"]);
    const uploadId = uploaded.files[0].id as string;
    expect((await (await listUploads()).json()).files).toHaveLength(1);

    const build = () => createDraft(request("drafts", "POST", JSON.stringify({ uploadIds: [uploadId] })));
    expect((await build()).status).toBe(422);
    await runParser((await getUserId())!, uploadId, BETA_PARSER);
    const draft = await (await build()).json();
    expect((await (await listDrafts()).json()).drafts).toHaveLength(1);

    const page = await (await readDraft(request(`drafts/${draft.id}?limit=1&filter=all`), params(draft.id))).json();
    expect([page.total, page.rows.length]).toEqual([1, 1]);
    const edit = JSON.stringify({ edits: [{ type: "row", id: page.rows[0].id, category: "Entertainment" }] });
    expect((await editDraft(request(`drafts/${draft.id}`, "PATCH", edit), params(draft.id))).status).toBe(200);
    expect((await editDraft(request(`drafts/${draft.id}`, "PATCH", "{}"), params(draft.id))).status).toBe(400);

    const path = `drafts/${draft.id}/confirm`;
    expect((await confirm(request(path, "POST", undefined, "http://evil.test"), params(draft.id))).status).toBe(403);
    const send = (revision: string) => confirm(request(path, "POST", JSON.stringify({ revision })), params(draft.id));
    const stale = await send(draft.revision);
    expect([stale.status, await stale.json()]).toEqual([409, { error: "changed", draftId: draft.id }]);
    const { summary } = await (await readDraft(request(`drafts/${draft.id}`), params(draft.id))).json();
    expect((await send(summary.revision)).status).toBe(200);
    expect((await discard(request(`drafts/${draft.id}`, "DELETE"), params(draft.id))).status).toBe(409);
    expect((await (await listImports()).json()).imports).toHaveLength(1);
    expect((await (await undo(request(`imports/${draft.id}/undo`, "POST"), params(draft.id))).json()).status).toBe("undone");

    expect((await readDraft(request("drafts/nothing"), params("nothing"))).status).toBe(404);
    cookie = "expired";
    const signedOut = await readDraft(request(`drafts/${draft.id}`), params(draft.id));
    expect([signedOut.status, await signedOut.json()]).toEqual([401, { error: "signed_out" }]);
    expect((await (await listImports()).json()).imports).toEqual([]);
  });

  it("refuse other origins and oversized bodies before creating anything", async () => {
    expect((await upload(request("uploads", "POST", form(["a.csv", "x"]), "http://evil.test"))).status).toBe(403);
    let sent = 0;
    const endless = new ReadableStream<Uint8Array>({
      pull(controller) {
        sent += 1024 * 1024;
        controller.enqueue(new Uint8Array(1024 * 1024));
      },
    });
    const huge = new Request("http://app.test/api/import/uploads", {
      method: "POST",
      headers: { host: "app.test", origin: "http://app.test", "content-type": "multipart/form-data; boundary=x" },
      body: endless,
      duplex: "half",
    } as RequestInit);
    expect((await upload(huge)).status).toBe(413);
    expect(sent).toBeLessThan(SERVICE_LIMITS.requestBytes + 8 * 1024 * 1024);
    expect((await upload(request("uploads", "POST", "nonsense"))).status).toBe(400);
    cookie = undefined;
    expect((await upload(request("uploads", "POST", form(["a.csv", "x"])))).status).toBe(401);
  });
});
