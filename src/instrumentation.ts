/** Refuses to start on a bad AI setup (e.g. a budget that cannot be enforced). */
export async function register() {
  // Positive check: the edge build then leaves out the Node-only module.
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { checkAiSetup } = await import("@/lib/ai/startup");
    checkAiSetup();
  }
}
