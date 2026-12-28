"use client";

import * as React from "react";
import { Dialog as DialogPrimitive } from "radix-ui";
import { useReturnFocus } from "@/lib/use-return-focus";
import { cn } from "@/lib/utils";

function Dialog(props: React.ComponentProps<typeof DialogPrimitive.Root>) {
  return <DialogPrimitive.Root data-slot="dialog" {...props} />;
}

/** Mounts only while open, so that it sees what had the focus before. */
function DialogBody({ onCloseAutoFocus, ...props }: React.ComponentProps<typeof DialogPrimitive.Content>) {
  return <DialogPrimitive.Content {...props} onCloseAutoFocus={useReturnFocus(onCloseAutoFocus)} />;
}

function DialogContent({ className, children, ...props }: React.ComponentProps<typeof DialogPrimitive.Content>) {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay data-slot="dialog-overlay" className="fixed inset-0 z-50 bg-scrim" />
      <DialogBody
        data-slot="dialog-content"
        aria-describedby={undefined}
        className={cn(
          // Centred without a transform, so that fixed things inside (the notice) still sit on the screen.
          "fixed inset-0 z-50 m-auto h-fit max-h-[calc(100dvh-24px)] w-[min(640px,calc(100vw-24px))] overflow-auto rounded-card bg-popover p-6 text-popover-foreground shadow-dialog outline-none",
          className
        )}
        {...props}
      >
        {children}
      </DialogBody>
    </DialogPrimitive.Portal>
  );
}

function DialogTitle({ className, ...props }: React.ComponentProps<typeof DialogPrimitive.Title>) {
  return <DialogPrimitive.Title data-slot="dialog-title" className={cn("text-lg font-semibold", className)} {...props} />;
}

export { Dialog, DialogContent, DialogTitle };
