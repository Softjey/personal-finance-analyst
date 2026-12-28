"use client";

import * as React from "react";
import { ToggleGroup } from "radix-ui";
import { cn } from "@/lib/utils";

const Variant = React.createContext<"track" | "choices">("track");

/**
 * One choice of a few, side by side (shadcn's toggle group). Exactly one stays chosen.
 * `track` is the grey bar of tabs; `choices` are separate grey buttons, the chosen one green
 * (the kind of account in a form, personal or business in filters).
 */
function Segmented({
  className,
  value,
  onValueChange,
  variant = "track",
  ...props
}: Omit<React.ComponentProps<"div">, "defaultValue" | "onChange" | "dir"> & { value: string; onValueChange: (value: string) => void; variant?: "track" | "choices" }) {
  return (
    <Variant.Provider value={variant}>
      <ToggleGroup.Root
        type="single"
        value={value}
        onValueChange={(next) => next && onValueChange(next)}
        data-slot="segmented"
        className={cn("inline-flex max-xs:max-w-full max-xs:flex-wrap", variant === "track" ? "gap-0.5 rounded-[10px] bg-segment p-[3px]" : "flex-wrap gap-1.5", className)}
        {...props}
      />
    </Variant.Provider>
  );
}

function SegmentedItem({ className, ...props }: React.ComponentProps<typeof ToggleGroup.Item>) {
  const variant = React.useContext(Variant);
  return (
    <ToggleGroup.Item
      data-slot="segmented-item"
      className={cn(
        "min-h-9 cursor-pointer rounded-md border-0 px-3 font-medium disabled:cursor-default",
        variant === "track"
          ? "flex-auto bg-transparent text-sm text-muted-foreground data-[state=on]:bg-card data-[state=on]:text-foreground data-[state=on]:shadow-segment max-xs:px-2.5"
          : "bg-muted text-ui text-foreground data-[state=on]:bg-primary data-[state=on]:text-primary-foreground",
        className
      )}
      {...props}
    />
  );
}

export { Segmented, SegmentedItem };
