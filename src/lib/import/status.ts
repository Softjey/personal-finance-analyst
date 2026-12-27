/** What the import page shows, read for the first render and again while it is open. */
import type { ImportStatus } from "@/components/start-import/logic";
import { listDrafts, listImports, listUploads } from "@/lib/import/service";
import { listConnections } from "@/lib/oauth/tokens";

export const importStatus = (userId: string): ImportStatus => ({
  uploads: listUploads(userId).map(({ id, name, rowCount, knownRecipe, parsed, unread }) => ({ id, name, rowCount, knownRecipe, parsed, unread })),
  drafts: listDrafts(userId).map(({ id, files }) => ({ id, files })),
  imports: listImports(userId),
  connections: listConnections(userId).map(({ assistant }) => ({ assistant })),
});
