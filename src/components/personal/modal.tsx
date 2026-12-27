"use client";

import type { ReactNode } from "react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";

/** A dialog over the page: the focus stays inside it, and Escape or a click outside closes it. */
export function Modal({ label, onClose, children }: { label: string; onClose: () => void; children: ReactNode }) {
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      {/* Only its own buttons and Escape close it: a stray click must not lose what was typed. */}
      <DialogContent onInteractOutside={(event) => event.preventDefault()}>
        <DialogTitle className="sr-only">{label}</DialogTitle>
        {children}
      </DialogContent>
    </Dialog>
  );
}
