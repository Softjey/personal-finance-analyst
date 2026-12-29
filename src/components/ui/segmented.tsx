"use client";

import * as React from "react";
import { ToggleGroup } from "radix-ui";
import { cn } from "@/lib/utils";

const Look = React.createContext<{ variant: "track" | "choices"; size: "default" | "sm" }>({ variant: "track", size: "default" });

/**
 * One choice of a few, side by side (shadcn's toggle group). Exactly one stays chosen.
 * `track` is the grey bar of tabs; `choices` are separate grey buttons, the chosen one green
 * (the kind of account in a form, personal or business in filters). `size="sm"` is the small bar
 * inside a card of Analytics.
 */
function Segmented({
  className,
  value,
  onValueChange,
  variant = "track",
  size = "default",
  ...props
}: Omit<React.ComponentProps<"div">, "defaultValue" | "onChange" | "dir"> & { value: string; onValueChange: (value: string) => void; variant?: "track" | "choices"; size?: "default" | "sm" }) {
  return (
    <Look.Provider value={{ variant, size }}>
      <ToggleGroup.Root
        type="single"
        value={value}
        onValueChange={(next) => next && onValueChange(next)}
        data-slot="segmented"
        className={cn("inline-flex max-xs:max-w-full max-xs:flex-wrap", variant === "choices" ? "flex-wrap gap-1.5" : size === "sm" ? "gap-0.5 rounded-[9px] bg-segment p-0.5" : "gap-0.5 rounded-[10px] bg-segment p-[3px]", className)}
        {...props}
      />
    </Look.Provider>
  );
}

function SegmentedItem({ className, ...props }: React.ComponentProps<typeof ToggleGroup.Item>) {
  const { variant, size } = React.useContext(Look);
  return (
    <ToggleGroup.Item
      data-slot="segmented-item"
      className={cn(
        "min-h-9 cursor-pointer rounded-md border-0 px-3 font-medium disabled:cursor-default",
        variant === "track"
          ? "flex-auto bg-transparent text-sm text-muted-foreground data-[state=on]:bg-card data-[state=on]:text-foreground data-[state=on]:shadow-segment max-xs:px-2.5"
          : "bg-muted text-ui text-foreground data-[state=on]:bg-primary data-[state=on]:text-primary-foreground",
        size === "sm" && "min-h-[30px] rounded-[7px] px-2.5 text-xs data-[state=on]:font-semibold",
        className
      )}
      {...props}
    />
  );
}

export { Segmented, SegmentedItem };
