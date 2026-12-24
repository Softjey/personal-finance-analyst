import { openAppDb, transaction } from "@/lib/db";

export const dynamic = "force-dynamic";

/**
 * For the host's health check: the database opens, has its schema and takes a write lock (a read-only
 * or missing disk fails here). Says nothing else, and never opens a user's file.
 */
export function GET() {
  const headers = { "cache-control": "no-store" };
  try {
    const db = openAppDb();
    transaction(db, () => db.prepare("SELECT 1 FROM users LIMIT 1").get());
    return Response.json({ ok: true }, { headers });
  } catch (error) {
    console.error("health check failed:", error instanceof Error ? error.name : typeof error);
    return Response.json({ ok: false }, { status: 503, headers });
  }
}
