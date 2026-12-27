"use client";

/** The person's page and own charts in the browser: what the server has, and the changes of it. */
import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";
import type { ChartId, DashboardLayout, DashboardState } from "@/lib/dashboard/types";

const request = async (method: "GET" | "PUT" | "DELETE" | "POST", url: string, body?: object): Promise<Record<string, unknown> | null> => {
  const response = await fetch(url, {
    method,
    cache: "no-store",
    ...(body && { body: JSON.stringify(body), headers: { "content-type": "application/json" } }),
  }).catch(() => null);
  return response?.ok ? ((await response.json().catch(() => null)) as Record<string, unknown> | null) : null;
};

export function useDashboard(initial: DashboardState) {
  const router = useRouter();
  const [state, setState] = useState(initial);
  const [seen, setSeen] = useState(initial);
  const [failed, setFailed] = useState(false);
  // The server sends the page again after an assistant changed it (`router.refresh`).
  if (initial !== seen) {
    setSeen(initial);
    setState(initial);
  }

  const reload = useCallback(async () => {
    const next = await request("GET", "/api/dashboard");
    if (next) setState(next as unknown as DashboardState);
  }, []);

  /** Shows the layout at once and takes it back if it could not be saved. */
  const save = useCallback(
    async (layout: DashboardLayout): Promise<boolean> => {
      setFailed(false);
      setState((current) => ({ ...current, layout }));
      const saved = await request("PUT", "/api/dashboard/layout", { layout });
      if (!saved) {
        setFailed(true);
        await reload();
        return false;
      }
      // Only the server knows the standard page and whether this is it.
      await reload();
      router.refresh();
      return true;
    },
    [reload, router]
  );

  const deleteChart = useCallback(
    async (id: ChartId): Promise<boolean> => {
      setFailed(false);
      const done = await request("DELETE", `/api/dashboard/charts/${id}`);
      setFailed(!done);
      await reload();
      router.refresh();
      return Boolean(done);
    },
    [reload, router]
  );

  return { ...state, failed, save, deleteChart, reload };
}
