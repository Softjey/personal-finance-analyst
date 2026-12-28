"use client";

/** The personal model as the page and the rule editor read it, and how they change it. */
import { useCallback, useEffect, useState } from "react";
import { send, useChange } from "@/components/manual/client";
import type { Change } from "@/lib/personal/changes";
import type { AutoRule, RuleStats } from "@/components/automation/contract";
import type { CatalogData, MemoryNote, OwnAccount } from "@/lib/personal/types";

export interface PersonalData {
  catalog: CatalogData;
  rules: AutoRule[];
  ownAccounts: OwnAccount[];
  memory: MemoryNote[];
  accounts: { id: string; name: string; type: string; kind?: string; currency: string }[];
  counts: Record<string, number>;
  /** Sent only by the automation engine, which also understands the new conditions and actions. */
  ruleStats?: RuleStats[];
  examples?: Record<string, string[]>;
}

export function usePersonal() {
  const [data, setData] = useState<PersonalData | null>(null);
  const [version, setVersion] = useState(0);
  const { change, busy } = useChange();

  useEffect(() => {
    let stale = false;
    void fetch("/api/personal")
      .then((response) => response.json() as Promise<PersonalData>)
      .then((next) => !stale && setData(next))
      .catch(() => {});
    return () => {
      stale = true;
    };
  }, [version]);

  const apply = useCallback(
    async (request: Change, done?: string): Promise<boolean> => {
      const ok = await change(() => send("POST", "/api/personal", { change: request }), done ? () => done : undefined);
      setVersion((current) => current + 1);
      return ok;
    },
    [change]
  );

  return { data, apply, busy };
}
