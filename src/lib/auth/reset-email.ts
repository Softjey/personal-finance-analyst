/** Password reset mail through the Resend HTTP API (https://resend.com/docs/api-reference/emails/send-email). */
import { translate, type Lang } from "@/lib/i18n";

/**
 * A reset link must never be built from request headers, which a visitor can forge to have the link
 * point at their own site. So a production server needs APP_URL to offer resets at all.
 */
export const resetAvailable = (): boolean =>
  Boolean(
    process.env.RESEND_API_KEY?.trim() &&
      process.env.EMAIL_FROM?.trim() &&
      (process.env.APP_URL || process.env.NODE_ENV !== "production")
  );

export const sendResetEmail = async (to: string, link: string, lang: Lang): Promise<void> => {
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { authorization: `Bearer ${process.env.RESEND_API_KEY}`, "content-type": "application/json" },
    body: JSON.stringify({
      from: process.env.EMAIL_FROM,
      to: [to],
      subject: translate(lang, "auth.mail.subject"),
      text: translate(lang, "auth.mail.text", { link }),
    }),
    signal: AbortSignal.timeout(10_000),
  });
  // Only the status: the answer may repeat the address.
  if (!response.ok) throw new Error(`Resend answered ${response.status}`);
};
