import { afterEach, describe, expect, it, vi } from "vitest";
import { useTempDataDir } from "@/test-utils";
import { claimSlot, diskLow } from "./guard";

const from = (ip: string) => new Request("http://localhost/", { headers: { "x-test-ip": ip } });
afterEach(() => vi.unstubAllEnvs());

describe("claimSlot", () => {
  it("holds one address to its share and everybody to the total", () => {
    vi.stubEnv("TRUSTED_IP_HEADER", "x-test-ip");
    vi.stubEnv("AI_IP_HASH_SECRET", "test");
    const limits = { total: 2, perIp: 1 };
    const first = claimSlot(from("203.0.113.1"), "test", limits)!;
    expect(first).toBeTypeOf("function");
    expect(claimSlot(from("203.0.113.1"), "test", limits)).toBeNull();
    const second = claimSlot(from("203.0.113.2"), "test", limits)!;
    expect(second).toBeTypeOf("function");
    expect(claimSlot(from("203.0.113.3"), "test", limits)).toBeNull();
    first();
    second();
    claimSlot(from("203.0.113.3"), "test", limits)!();
  });
});

describe("diskLow", () => {
  it("compares the free space of the data volume with the floor, which 0 turns off", () => {
    const temp = useTempDataDir();
    vi.stubEnv("MIN_FREE_DISK_MB", "1000000000");
    expect(diskLow()).toBe(true);
    vi.stubEnv("MIN_FREE_DISK_MB", "0");
    expect(diskLow()).toBe(false);
    temp.cleanup();
  });
});
