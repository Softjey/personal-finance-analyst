/** Route handlers have no size limit of their own: request bodies are read here, never past theirs. */

/** The one limit for JSON bodies of state-changing routes. File uploads have their own, larger ones. */
export const JSON_BODY_BYTES = 1024 * 1024;

/** The body as text, or null when it is larger than `maxBytes`, whatever Content-Length claims. */
export const readBody = async (request: Request, maxBytes = JSON_BODY_BYTES): Promise<string | null> => {
  if (Number(request.headers.get("content-length") ?? 0) > maxBytes) return null;
  if (!request.body) return "";
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of request.body as unknown as AsyncIterable<Uint8Array>) {
    size += chunk.byteLength;
    if (size > maxBytes) return null;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
};

export const TOO_LARGE = Symbol("too_large");

/** The parsed JSON body; null when it is not JSON (schemas then refuse it); `TOO_LARGE` over the limit. */
export const readJson = async (request: Request): Promise<unknown> => {
  const text = await readBody(request).catch(() => "");
  if (text === null) return TOO_LARGE;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

export const tooLarge = (error = "too_large"): Response => Response.json({ error }, { status: 413 });
