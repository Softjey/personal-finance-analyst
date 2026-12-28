/** How an import records which assistant made it (`import_drafts.client`). */
import { openAppDb } from "@/lib/db";
import { assistantOf, type AssistantId } from "@/lib/oauth/assistants";
import { hashSecret } from "@/lib/auth/session";

/** An assistant we can name, or "mcp" for any other program. */
export type ImportClient = AssistantId | "mcp";

/** Of the token a request came with: the OAuth client's addresses say which assistant it is. */
export const clientOfToken = (token: string): ImportClient => {
  const row = openAppDb()
    .prepare(
      `SELECT c.name AS name, c.redirect_uris AS uris, t.label AS label FROM oauth_tokens t
         LEFT JOIN oauth_clients c ON c.client_id = t.client_id WHERE t.token_hash = ?`
    )
    .get(hashSecret(token)) as { name: string | null; uris: string | null; label: string | null } | undefined;
  const name = row?.name ?? row?.label ?? "";
  const uris = row?.uris ? (JSON.parse(row.uris) as string[]) : [];
  return assistantOf(name, uris) ?? "mcp";
};
