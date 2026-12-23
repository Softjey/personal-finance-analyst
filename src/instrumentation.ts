/** Refuses to start on a bad AI setup (e.g. a budget that cannot be enforced). */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { aiConfig } = await import("@/lib/ai/config");
  const { trustedIpHeader } = await import("@/lib/ai/ip");
  const config = aiConfig();
  if (config.model && config.ipWeeklyTokens && !trustedIpHeader()) {
    console.warn("The per-IP AI cap is off: set TRUSTED_IP_HEADER to the client-address header of your proxy.");
  }
}
