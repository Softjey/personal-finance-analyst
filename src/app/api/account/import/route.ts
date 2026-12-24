import { limitByIp, tooManyRequests } from "@/lib/ai/rate-limit";
import { getUserId, NewUserLimitError, requireSameOrigin, requireUserId } from "@/lib/auth";
import { claimSlot, diskFull, diskLow } from "@/lib/http/guard";
import { hasContent } from "@/lib/settings/account";
import { importData, ImportError, MAX_IMPORT_BYTES, parseExport } from "@/lib/settings/import";

/** A large file takes a few hundred MB while being checked, so only a few at a time. */
const SLOTS = { total: 2, perIp: 1 };

const STATUS = { invalid_file: 400, unsupported_version: 400, not_empty: 409 };
const fail = (error: string, status: number) => Response.json({ error }, { status });

/** The body as text, or null once it is over the limit, whatever Content-Length claims. */
const readLimited = async (request: Request): Promise<string | null> => {
  if (Number(request.headers.get("content-length")) > MAX_IMPORT_BYTES) return null;
  const decoder = new TextDecoder();
  let size = 0;
  let text = "";
  const reader = request.body?.getReader();
  if (!reader) return "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    size += value.byteLength;
    if (size > MAX_IMPORT_BYTES) {
      await reader.cancel();
      return null;
    }
    text += decoder.decode(value, { stream: true });
  }
};

export async function POST(request: Request) {
  const forbidden = requireSameOrigin(request);
  if (forbidden) return forbidden;
  const limited = limitByIp(request, "account-import", 10, 10 * 60 * 1000);
  if (limited) return limited;
  const current = await getUserId();
  if (current && hasContent(current)) return fail("not_empty", 409);
  if (diskLow()) return diskFull();
  // One per address: a slow upload must not keep everybody else out.
  const release = claimSlot(request, "account-import", SLOTS);
  if (!release) return fail("busy", 503);

  try {
    const text = await readLimited(request);
    if (text === null) return fail("too_big", 413);
    const data = parseExport(text);
    return Response.json({ ok: true, ...importData(await requireUserId(), data) });
  } catch (error) {
    if (error instanceof NewUserLimitError) return tooManyRequests(error.retryAfterMs);
    if (error instanceof ImportError) return fail(error.code, STATUS[error.code]);
    return fail("failed", 500);
  } finally {
    release();
  }
}
