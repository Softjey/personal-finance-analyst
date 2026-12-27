import * as React from "react";
import { cn } from "@/lib/utils";

type CardProps = React.HTMLAttributes<HTMLElement> & { as?: "div" | "section" | "article" | "li"; ref?: React.Ref<HTMLElement> };

/** The white panel everything sits on. */
function Card({ as = "section", className, ref, ...props }: CardProps) {
  const Comp = as as "section";
  return <Comp ref={ref} data-slot="card" className={cn("min-w-0 rounded-card border bg-card p-6 text-card-foreground max-sm:p-4.5", className)} {...props} />;
}

/** Title on one side, its controls on the other. */
function CardHeader({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="card-header" className={cn("mb-3.5 flex flex-wrap items-start justify-between gap-2.5", className)} {...props} />;
}

function CardTitle({ className, ...props }: React.ComponentProps<"h2">) {
  return <h2 data-slot="card-title" className={cn("text-title font-semibold tracking-[-0.01em]", className)} {...props} />;
}

export { Card, CardHeader, CardTitle };
