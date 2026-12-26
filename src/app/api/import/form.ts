import { SERVICE_LIMITS } from "@/lib/import/service";

/** Multipart field names and boundaries on top of the files themselves. */
const FORM_OVERHEAD = 64 * 1024;

/** Reads the form, stopping as soon as the body is larger than allowed, declared or not. */
export const readUploadForm = async (request: Request): Promise<FormData | "too_large" | null> => {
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
