"use client";

import * as React from "react";
import { Switch as Primitive } from "radix-ui";
import { cn } from "@/lib/utils";

/** On or off (shadcn's Switch). The invisible margin makes it easy to tap. */
function Switch({ className, ...props }: React.ComponentProps<typeof Primitive.Root>) {
  return (
    <Primitive.Root
      data-slot="switch"
      className={cn(
        "relative inline-flex h-6 w-[42px] flex-none cursor-pointer items-center rounded-full border-0 bg-input p-[3px] outline-offset-2 after:absolute after:-inset-2.5 data-[state=checked]:bg-primary",
        className
      )}
      {...props}
    >
      <Primitive.Thumb className="block size-[18px] rounded-full bg-card shadow-segment data-[state=checked]:translate-x-[18px] motion-safe:transition-transform" />
    </Primitive.Root>
  );
}

export { Switch };
