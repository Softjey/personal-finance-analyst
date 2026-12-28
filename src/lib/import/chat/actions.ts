/** What a button of the card may send, from the app's chat or from an assistant. */
import { z } from "zod";

const draftId = z.string().max(80);

export const cardAction = z.discriminatedUnion("action", [
  z.object({ action: z.literal("answer"), draftId, questionId: z.string().max(400), optionId: z.string().max(120) }),
  z.object({ action: z.literal("confirm"), draftId, revision: z.string().max(80) }),
  z.object({ action: z.literal("discard"), draftId }),
  z.object({ action: z.literal("undo"), draftId }),
  z.object({ action: z.literal("selection"), draftId, ids: z.array(z.string().max(80)).max(5000), filter: z.string().max(300) }),
]);
