/** Runs jobs in parallel up to a limit, retrying outages only, and stopping at a fatal error. */
import { FatalError, InfraError } from "./types.ts";

export interface PoolResult {
  finished: number;
  infraFailures: number;
  infraRetries: number;
  errors: string[];
}

export const runPool = async <J>(
  jobs: J[],
  work: (job: J, retries: number) => Promise<void>,
  { parallel, retries = 2, backoffMs = 5000 }: { parallel: number; retries?: number; backoffMs?: number }
): Promise<PoolResult> => {
  const result: PoolResult = { finished: 0, infraFailures: 0, infraRetries: 0, errors: [] };
  let next = 0;
  let inARow = 0;
  let fatal: Error | null = null;
  const worker = async () => {
    while (!fatal && next < jobs.length) {
      const job = jobs[next++];
      for (let attempt = 0; ; attempt += 1) {
        try {
          await work(job, attempt);
          result.finished += 1;
          inARow = 0;
        } catch (error) {
          if (error instanceof InfraError && attempt < retries && !fatal) {
            result.infraRetries += 1;
            await new Promise((resolve) => setTimeout(resolve, backoffMs * (attempt + 1)));
            continue;
          }
          // Anything unexpected is a fault of the harness, not a score: stop rather than guess.
          if (error instanceof InfraError) {
            result.infraFailures += 1;
            result.errors.push(error.message);
            // Outages in a row mean the service is down: leave the rest for another time.
            if (++inARow >= 3) next = jobs.length;
          } else fatal = error instanceof Error ? error : new FatalError(String(error));
        }
        break;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, parallel) }, worker));
  if (fatal) throw fatal;
  return result;
};
