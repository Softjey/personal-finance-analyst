import { handleChat } from "@/lib/chat/run";
import { readBody, tooLarge } from "@/lib/http/body";

export const maxDuration = 360;

export const POST = async (request: Request): Promise<Response> => {
  // Measured on a copy: the handler needs the original request, whose signal follows the connection.
  if ((await readBody(request.clone())) === null) return tooLarge("too_long");
  return handleChat(request);
};
