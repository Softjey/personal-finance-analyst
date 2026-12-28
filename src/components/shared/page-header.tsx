/** The heading of a page of the app, with its controls at the other end. */
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export function PageHeader({ title, actions, className }: { title: string; actions?: ReactNode; className?: string }) {
  return (
    <header data-slot="page-header" className={cn("flex flex-wrap items-center justify-between gap-x-4 gap-y-2", className)}>
      <h1 className="text-2xl font-semibold max-md:text-[21px]">{title}</h1>
      {actions && <div className="flex min-w-0 items-center gap-2">{actions}</div>}
    </header>
  );
}
