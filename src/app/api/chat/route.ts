import { handleChat } from "@/lib/chat/run";

export const maxDuration = 360;

/** `handleChat` checks the origin and the limits, then reads the body up to its own cap. */
export const POST = (request: Request): Promise<Response> => handleChat(request);
