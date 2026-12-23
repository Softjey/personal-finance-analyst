import { aiConfig, type AiConfig } from "./config";
import { trustedIpHeader } from "./ip";

export const checkAiSetup = (): void => {
  let config: AiConfig;
  try {
    config = aiConfig();
  } catch (error) {
    // Next would only answer every request with a 500; exiting makes the host report a failed start.
    console.error((error as Error).message);
    process.exit(1);
  }
  if (config.model && config.ipWeeklyTokens && !trustedIpHeader()) {
    console.warn("The per-IP AI cap is off: set TRUSTED_IP_HEADER to the client-address header of your proxy.");
  }
};
