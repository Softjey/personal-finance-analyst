/**
 * Files sent to a single-use upload link, by `curl` or by the page of that link. The link is the whole
 * authorisation: this route never reads cookies, so another site gains nothing by calling it.
 */
import { clientIp } from "@/lib/ai/ip";
import { limitByIp } from "@/lib/ai/rate-limit";
import { claimSlot, diskFull, diskLow } from "@/lib/http/guard";
import { findUploadLink, takeUploadLink } from "@/lib/import/links";
import { saveUploads, SERVICE_LIMITS, shortNumbers } from "@/lib/import/service";
import { readUploadForm } from "../../import/form";
import { fail, respond } from "../../import/http";

const SLOTS = { total: 6, perIp: 3 };
const gone = (): Response => Response.json({ error: "link_expired" }, { status: 404, headers: { "cache-control": "no-store" } });

export async function POST(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const limited = limitByIp(request, "upload-link", 20, 10 * 60 * 1000);
  if (limited) return limited;
  const { token } = await params;
  const userId = findUploadLink(token ?? "");
  if (!userId) return gone();
  if (diskLow()) return diskFull();
  const release = claimSlot(request, "upload", SLOTS);
  if (!release) return fail("busy");
  try {
    const form = await readUploadForm(request);
    if (form === "too_large") return fail("too_large");
    const files = form?.getAll("files").filter((item): item is File => typeof item !== "string") ?? [];
    if (files.length === 0) return fail("invalid");
    if (files.length > SERVICE_LIMITS.filesPerRequest) return fail("too_large");
    // Used up only once there is something to take, and by one request.
    if (!takeUploadLink(token)) return gone();
    return await respond(async () => {
      const inputs = await Promise.all(
        files.map(async (file) => ({ name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) }))
      );
      const results = await saveUploads(userId, inputs, { ip: clientIp(request) });
      return { files: results.map((item) => ({ ...item, name: shortNumbers(item.name) })) };
    });
  } finally {
    release();
  }
}
