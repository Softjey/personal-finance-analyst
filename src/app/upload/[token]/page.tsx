import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { UploadLink } from "@/components/import/upload-link";
import { accountOf, getUserId } from "@/lib/auth";
import { findUploadLink } from "@/lib/import/links";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { robots: { index: false } };

/**
 * The page of an upload link an assistant made. Opening it takes nothing from the link, and in a
 * browser it works only for the account that made it: a link sent by a stranger cannot collect
 * somebody else's statements.
 */
export default async function UploadPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const userId = await getUserId();
  if (!userId || !accountOf(userId).signedIn) {
    redirect(`/sign-in?${new URLSearchParams({ next: `/upload/${token}` })}`);
  }
  const owner = findUploadLink(token);
  return <UploadLink token={token} state={!owner ? "expired" : owner === userId ? "ready" : "other"} />;
}
