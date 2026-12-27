"use client";

import * as React from "react";
import { Dialog as SheetPrimitive } from "radix-ui";
import { useReturnFocus } from "@/lib/use-return-focus";
import { cn } from "@/lib/utils";

function Sheet(props: React.ComponentProps<typeof SheetPrimitive.Root>) {
  return <SheetPrimitive.Root data-slot="sheet" {...props} />;
}

/** Mounts only while open, so that it sees what had the focus before. */
function SheetBody({ onCloseAutoFocus, ...props }: React.ComponentProps<typeof SheetPrimitive.Content>) {
  return <SheetPrimitive.Content {...props} onCloseAutoFocus={useReturnFocus(onCloseAutoFocus)} />;
}

/** A panel that comes up from the bottom of a phone, over a dimmed page. */
function SheetContent({ className, children, ...props }: React.ComponentProps<typeof SheetPrimitive.Content>) {
  return (
    <SheetPrimitive.Portal>
      <SheetPrimitive.Overlay data-slot="sheet-overlay" className="fixed inset-0 z-50 bg-scrim" />
      <SheetBody
        data-slot="sheet-content"
        aria-describedby={undefined}
        className={cn("fixed inset-x-0 bottom-0 z-50 flex max-h-[82vh] flex-col rounded-t-sheet bg-popover text-popover-foreground outline-none", className)}
        {...props}
      >
        {children}
      </SheetBody>
    </SheetPrimitive.Portal>
  );
}

function SheetTitle({ className, ...props }: React.ComponentProps<typeof SheetPrimitive.Title>) {
  return <SheetPrimitive.Title data-slot="sheet-title" className={cn("text-title font-semibold", className)} {...props} />;
}

export { Sheet, SheetContent, SheetTitle };
