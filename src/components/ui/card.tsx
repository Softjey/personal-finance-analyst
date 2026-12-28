import * as React from "react";
import { cn } from "@/lib/utils";

type CardProps = React.HTMLAttributes<HTMLElement> & {
  as?: "div" | "section" | "article" | "li";
  ref?: React.Ref<HTMLElement>;
  /** `raised`: white with a soft shadow, on a grey page. `flat`: a grey block, on a white page. */
  tone?: "raised" | "flat";
};

/** The panel everything sits on. Neither tone has an outline. */
function Card({ as = "section", tone = "raised", className, ref, ...props }: CardProps) {
  const Comp = as as "section";
  return <Comp ref={ref} data-slot="card" className={cn("min-w-0 text-card-foreground", tone === "raised" ? "rounded-[20px] bg-card p-5 shadow-card max-sm:p-4" : "rounded-xl bg-muted p-3.5", className)} {...props} />;
}

/** Title on one side, its controls on the other. */
function CardHeader({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="card-header" className={cn("mb-3.5 flex flex-wrap items-start justify-between gap-2.5", className)} {...props} />;
}

function CardTitle({ className, ...props }: React.ComponentProps<"h2">) {
  return <h2 data-slot="card-title" className={cn("text-base font-semibold", className)} {...props} />;
}

export { Card, CardHeader, CardTitle };
