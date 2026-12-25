import { describe, expect, it } from "vitest";
import { BusyError, hashPassword, PARALLEL_HASHES, QUEUED_HASHES, verifyPassword } from "./password";

describe("password hashing", () => {
  it("salts every hash and accepts only the right password", async () => {
    const [first, second] = await Promise.all([hashPassword("correct horse"), hashPassword("correct horse")]);
    expect(first).not.toBe(second);
    expect(first).toMatch(/^scrypt\$32768\$8\$3\$/);
    expect(first).not.toContain("correct");
    expect(await verifyPassword("correct horse", first)).toBe(true);
    expect(await verifyPassword("Correct horse", first)).toBe(false);
    expect(await verifyPassword("correct horse", null)).toBe(false);
  });

  it("leaves the server answering while it hashes", async () => {
    let ticks = 0;
    const timer = setInterval(() => (ticks += 1), 5);
    await hashPassword("correct horse");
    clearInterval(timer);
    expect(ticks).toBeGreaterThan(1);
  });

  it("refuses more work than it can queue, and recovers", async () => {
    const results = await Promise.allSettled(
      Array.from({ length: PARALLEL_HASHES + QUEUED_HASHES + 3 }, () => hashPassword("correct horse"))
    );
    const refused = results.filter((result) => result.status === "rejected");
    expect(refused).toHaveLength(3);
    for (const result of refused) expect(result.reason).toBeInstanceOf(BusyError);
    await expect(hashPassword("correct horse")).resolves.toMatch(/^scrypt/);
  }, 60_000);
});
