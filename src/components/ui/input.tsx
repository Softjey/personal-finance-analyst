import * as React from "react";
import { cn } from "@/lib/utils";

/** The look shared by every text control: inputs, textareas and selects. */
export const control =
  "min-w-0 rounded-lg border border-input bg-card text-ui text-foreground outline-none placeholder:text-muted-foreground/80 focus-visible:border-primary focus-visible:ring-3 focus-visible:ring-brand-soft disabled:cursor-default disabled:text-muted-foreground aria-invalid:border-bad";

function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return <input type={type} data-slot="input" className={cn(control, "min-h-10 px-3 py-2 max-md:min-h-11", className)} {...props} />;
}

export { Input };
