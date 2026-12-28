"use client";

import * as React from "react";
import { Checkbox as CheckboxPrimitive } from "radix-ui";
import { CheckIcon, MinusIcon } from "@/components/icons";
import { cn } from "@/lib/utils";

/** `checked="indeterminate"` draws the dash of a partly ticked group. */
function Checkbox({ className, ...props }: React.ComponentProps<typeof CheckboxPrimitive.Root>) {
  return (
    <CheckboxPrimitive.Root
      data-slot="checkbox"
      className={cn(
        "group/checkbox peer inline-flex size-4 flex-none cursor-pointer items-center justify-center rounded-[4px] border border-[#767676] bg-card p-0 text-primary-foreground outline-offset-2 focus-visible:outline-2 focus-visible:outline-ring disabled:cursor-default disabled:opacity-50 data-checked:border-primary data-checked:bg-primary data-[state=indeterminate]:border-primary data-[state=indeterminate]:bg-primary",
        className
      )}
      {...props}
    >
      <CheckboxPrimitive.Indicator data-slot="checkbox-indicator" className="grid place-content-center">
        <CheckIcon className="size-3 group-data-[state=indeterminate]/checkbox:hidden" strokeWidth={3.2} />
        <MinusIcon className="hidden size-3 group-data-[state=indeterminate]/checkbox:block" strokeWidth={3.5} />
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  );
}

export { Checkbox };
