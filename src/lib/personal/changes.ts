/** The changes the interface can ask for, each a batch call of the store. */
import { z } from "zod";
import {
  categoryInputSchema,
  categoryPatchSchema,
  categoryRemovalSchema,
  groupInputSchema,
  groupPatchSchema,
  notePatchSchema,
  noteTextSchema,
  ownAccountInputSchema,
  ownAccountPatchSchema,
  ruleInputSchema,
  rulePatchSchema,
} from "./schemas";
import * as store from "./store";

const ids = z.array(z.string().max(64)).min(1).max(500);
const list = <T extends z.ZodType>(item: T) => z.array(item).min(1).max(100);

export const changeSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("rules.create"), items: list(ruleInputSchema) }),
  z.object({ type: z.literal("rules.update"), items: list(rulePatchSchema) }),
  z.object({ type: z.literal("rules.delete"), ids }),
  z.object({ type: z.literal("rules.reorder"), ids }),
  z.object({ type: z.literal("categories.create"), items: list(categoryInputSchema) }),
  z.object({ type: z.literal("categories.update"), items: list(categoryPatchSchema) }),
  z.object({ type: z.literal("categories.delete"), items: list(categoryRemovalSchema) }),
  z.object({ type: z.literal("groups.create"), items: list(groupInputSchema) }),
  z.object({ type: z.literal("groups.update"), items: list(groupPatchSchema) }),
  z.object({ type: z.literal("groups.delete"), ids }),
  z.object({ type: z.literal("accounts.create"), items: list(ownAccountInputSchema) }),
  z.object({ type: z.literal("accounts.update"), items: list(ownAccountPatchSchema) }),
  z.object({ type: z.literal("accounts.delete"), ids }),
  z.object({ type: z.literal("memory.add"), texts: list(noteTextSchema) }),
  z.object({ type: z.literal("memory.update"), items: list(notePatchSchema) }),
  z.object({ type: z.literal("memory.delete"), ids }),
]);
export type Change = z.input<typeof changeSchema>;

export const change = (userId: string, request: z.output<typeof changeSchema>): { ids?: string[] } => {
  switch (request.type) {
    case "rules.create":
      return { ids: store.createRules(userId, request.items).ids };
    case "rules.update":
      store.updateRules(userId, request.items);
      return {};
    case "rules.delete":
      store.deleteRules(userId, request.ids);
      return {};
    case "rules.reorder":
      store.reorderRules(userId, request.ids);
      return {};
    case "categories.create":
      return { ids: store.createCategories(userId, request.items) };
    case "categories.update":
      store.updateCategories(userId, request.items);
      return {};
    case "categories.delete":
      store.deleteCategories(userId, request.items);
      return {};
    case "groups.create":
      return { ids: store.createGroups(userId, request.items) };
    case "groups.update":
      store.updateGroups(userId, request.items);
      return {};
    case "groups.delete":
      store.deleteGroups(userId, request.ids);
      return {};
    case "accounts.create":
      return { ids: store.createOwnAccounts(userId, request.items) };
    case "accounts.update":
      store.updateOwnAccounts(userId, request.items);
      return {};
    case "accounts.delete":
      store.deleteOwnAccounts(userId, request.ids);
      return {};
    case "memory.add":
      return { ids: store.addMemory(userId, request.texts) };
    case "memory.update":
      store.updateMemory(userId, request.items);
      return {};
    case "memory.delete":
      store.deleteMemory(userId, request.ids);
      return {};
  }
};
