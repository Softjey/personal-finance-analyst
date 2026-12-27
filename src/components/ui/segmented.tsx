"use client";

import * as React from "react";
import { ToggleGroup } from "radix-ui";
import { cn } from "@/lib/utils";

/** One choice of a few, side by side (shadcn's toggle group). Exactly one stays chosen. */
function Segmented({ className, value, onValueChange, ...props }: Omit<React.ComponentProps<"div">, "defaultValue" | "onChange" | "dir"> & { value: string; onValueChange: (value: string) => void }) {
  return (
    <ToggleGroup.Root
      type="single"
      value={value}
      onValueChange={(next) => next && onValueChange(next)}
      data-slot="segmented"
      className={cn("inline-flex gap-0.5 rounded-lg bg-segment p-[3px] max-xs:max-w-full max-xs:flex-wrap", className)}
      {...props}
    />
  );
}

function SegmentedItem({ className, ...props }: React.ComponentProps<typeof ToggleGroup.Item>) {
  return (
    <ToggleGroup.Item
      data-slot="segmented-item"
      className={cn(
        "min-h-9 cursor-pointer rounded-md border-0 bg-transparent px-3.5 py-2 text-ui font-medium text-ink-2 data-[state=on]:bg-card data-[state=on]:text-foreground data-[state=on]:shadow-segment disabled:cursor-default max-md:min-h-11 max-xs:px-2.5",
        className
      )}
      {...props}
    />
  );
}

export { Segmented, SegmentedItem };
