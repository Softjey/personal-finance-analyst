import { handleChat } from "@/lib/chat/run";

export const maxDuration = 360;

export const POST = (request: Request): Promise<Response> => handleChat(request);
