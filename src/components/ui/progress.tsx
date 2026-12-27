"use client";

import * as React from "react";
import { Progress as ProgressPrimitive } from "radix-ui";
import { cn } from "@/lib/utils";

/** A thin bar; the colour is the category's or the meaning's. Without a `value` it only says that work goes on. */
function Progress({ className, value, color, ...props }: React.ComponentProps<typeof ProgressPrimitive.Root> & { color?: string }) {
  const share = value === null || value === undefined ? null : Math.max(0, Math.min(100, value));
  return (
    <ProgressPrimitive.Root data-slot="progress" value={share} className={cn("h-2 overflow-hidden rounded bg-segment", className)} {...props}>
      <ProgressPrimitive.Indicator data-slot="progress-indicator" className={cn("block h-full rounded bg-primary", share === null && "animate-pulse")} style={{ width: `${share ?? 100}%`, ...(color ? { background: color } : {}) }} />
    </ProgressPrimitive.Root>
  );
}

export { Progress };
