"use client";

import * as React from "react";
import { Switch as Primitive } from "radix-ui";
import { cn } from "@/lib/utils";

/** On or off (shadcn's Switch). The invisible margin makes it easy to tap. `sm` is the one in menus. */
function Switch({ className, size = "default", ...props }: React.ComponentProps<typeof Primitive.Root> & { size?: "default" | "sm" }) {
  return (
    <Primitive.Root
      data-slot="switch"
      data-size={size}
      className={cn(
        "group/switch relative inline-flex h-6 w-[42px] flex-none cursor-pointer items-center rounded-full border-0 bg-switch-off p-[3px] outline-offset-2 after:absolute after:-inset-2.5 data-[size=sm]:h-5 data-[size=sm]:w-9 data-[state=checked]:bg-primary",
        className
      )}
      {...props}
    >
      <Primitive.Thumb className="block size-[18px] rounded-full bg-card group-data-[size=sm]/switch:size-3.5 data-[state=checked]:translate-x-[18px] group-data-[size=sm]/switch:data-[state=checked]:translate-x-4 motion-safe:transition-transform" />
    </Primitive.Root>
  );
}

export { Switch };
