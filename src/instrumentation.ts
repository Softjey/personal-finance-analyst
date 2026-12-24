/** Runs once at server start: refuses a bad AI setup (e.g. a budget that cannot be enforced), then starts housekeeping. */
export async function register() {
  // Positive check: the edge build then leaves out the Node-only modules.
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { checkAiSetup } = await import("@/lib/ai/startup");
    checkAiSetup();
    const { startHousekeeping } = await import("@/lib/settings/housekeeping");
    startHousekeeping();
  }
}
