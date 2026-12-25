import { limitByIp } from "@/lib/ai/rate-limit";
import { getUserId, requireAccountId, requireSameOrigin } from "@/lib/auth";
import { listUploads, saveUploads, SERVICE_LIMITS, sweepExpired } from "@/lib/import/service";
import { fail, respond } from "../http";
import { claimSlot, diskFull, diskLow } from "@/lib/http/guard";

/** Multipart field names and boundaries on top of the files themselves. */
const FORM_OVERHEAD = 64 * 1024;

/** Reads the form, stopping as soon as the body is larger than allowed, declared or not. */
const readForm = async (request: Request): Promise<FormData | "too_large" | null> => {
  const limit = SERVICE_LIMITS.requestBytes + FORM_OVERHEAD;
  if (Number(request.headers.get("content-length") ?? 0) > limit) return "too_large";
  if (!request.body) return null;
  let size = 0;
  let exceeded = false;
  const counted = request.body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        size += chunk.byteLength;
        if (size > limit) {
          exceeded = true;
          controller.error(new Error("too large"));
        } else controller.enqueue(chunk);
      },
    })
  );
  try {
    return await new Response(counted, { headers: { "content-type": request.headers.get("content-type") ?? "" } }).formData();
  } catch {
    return exceeded ? "too_large" : null;
  }
};

const SLOTS = { total: 6, perIp: 3 };

/** Multipart form, one or more `files` fields. Answers per file. */
export async function POST(request: Request) {
  const forbidden = requireSameOrigin(request);
  if (forbidden) return forbidden;
  const limited = limitByIp(request, "upload", 30, 10 * 60 * 1000);
  if (limited) return limited;
  const userId = await requireAccountId();
  if (userId instanceof Response) return userId;
  if (diskLow()) return diskFull();
  // Each request holds its files in memory, so only a few run at once.
  const release = claimSlot(request, "upload", SLOTS);
  if (!release) return fail("busy");
  try {
    return await receive(request, userId);
  } finally {
    release();
  }
}

const receive = async (request: Request, userId: string): Promise<Response> => {
  const form = await readForm(request);
  if (form === "too_large") return fail("too_large");
  const files = form?.getAll("files").filter((item): item is File => typeof item !== "string") ?? [];
  if (files.length === 0) return fail("invalid");
  if (files.length > SERVICE_LIMITS.filesPerRequest) return fail("too_large");
  sweepExpired();
  return respond(async () => {
    const inputs = await Promise.all(
      files.map(async (file) => ({ name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) }))
    );
    return { files: await saveUploads(userId, inputs) };
  });
};

export async function GET() {
  const userId = await getUserId();
  return respond(async () => ({ files: userId ? listUploads(userId) : [] }));
}
