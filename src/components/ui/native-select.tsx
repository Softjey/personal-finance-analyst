import * as React from "react";
import { ChevronDownIcon } from "@/components/icons";
import { control } from "@/components/ui/input";
import { cn } from "@/lib/utils";

type NativeSelectProps = React.ComponentProps<"select"> & {
  /** `bare` has no box of its own: it sits inside a labelled field. */
  variant?: "default" | "bare";
  wrapperClassName?: string;
};

/** The browser's own list, so that phones get their picker, with the theme's box around it. */
function NativeSelect({ className, wrapperClassName, variant = "default", ...props }: NativeSelectProps) {
  return (
    <span data-slot="native-select-wrapper" className={cn("relative inline-flex min-w-0 items-center", wrapperClassName)}>
      <select
        data-slot="native-select"
        className={cn(
          "w-full min-w-0 appearance-none truncate pr-7",
          variant === "default"
            ? cn(control, "min-h-10 py-1.5 pl-3 max-md:min-h-11")
            : "min-h-[22px] border-0 bg-transparent p-0 pr-5 text-ui font-semibold outline-none disabled:cursor-default disabled:text-muted-foreground",
          className
        )}
        {...props}
      />
      <ChevronDownIcon aria-hidden="true" data-slot="native-select-icon" className={cn("pointer-events-none absolute top-1/2 size-3.5 -translate-y-1/2", variant === "default" ? "right-2.5" : "right-0")} />
    </span>
  );
}

export { NativeSelect };
