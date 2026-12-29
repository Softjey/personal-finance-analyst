"use client";

/** The settings page's look: groups of plain rows, divided by lines. */
import { ChevronRightIcon } from "lucide-react";
import type { ReactNode } from "react";
import { panel, rows } from "@/components/automation/ui";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

export function Group({ title, children }: { title?: string; children: ReactNode }) {
  const list = <Card className={cn(panel, rows, "px-4.5 py-1 max-sm:px-4.5 max-sm:py-1")}>{children}</Card>;
  if (!title) return list;
  return (
    <>
      <h2 className="mt-2 -mb-1.5 px-1 text-sm font-semibold text-muted-foreground">{title}</h2>
      {list}
    </>
  );
}

export const row = "flex min-h-14 w-full items-center justify-between gap-3.5 py-2";

function Text({ label, hint, danger }: { label: ReactNode; hint?: ReactNode; danger?: boolean }) {
  return (
    <span className="flex min-w-0 flex-col gap-0.5">
      <span className={cn("text-sm font-semibold", danger && "text-[#dc2626]")}>{label}</span>
      {hint && <span className="text-xs leading-normal text-muted-foreground">{hint}</span>}
    </span>
  );
}

/** A name, an optional explanation and a control at the other end. */
export function Row({ label, hint, htmlFor, children, className }: { label: ReactNode; hint?: ReactNode; htmlFor?: string; children?: ReactNode; className?: string }) {
  const Name = htmlFor ? "label" : "span";
  return (
    <div className={cn(row, className)}>
      <Name htmlFor={htmlFor} className={cn("flex min-w-0", htmlFor && "cursor-pointer")}>
        <Text label={label} hint={hint} />
      </Name>
      {children}
    </div>
  );
}

/** A whole row that opens something. */
export function ActionRow({ label, hint, onClick, disabled, danger }: { label: string; hint?: string; onClick: () => void; disabled?: boolean; danger?: boolean }) {
  return (
    // The line between rows belongs to the wrapper: the button itself has no border.
    <div>
      <button type="button" className={cn(row, "cursor-pointer border-0 bg-transparent px-0 text-left disabled:cursor-default disabled:opacity-50")} disabled={disabled} onClick={onClick}>
        <Text label={label} hint={hint} danger={danger} />
        <ChevronRightIcon aria-hidden="true" className="size-4.5 flex-none text-muted-foreground" />
      </button>
    </div>
  );
}
