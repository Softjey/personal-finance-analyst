"use client";

import { useEffect, useRef, type ReactNode } from "react";

/** A dialog over the page: the browser keeps the focus inside it and closes it with Escape. */
export function Modal({ label, onClose, children }: { label: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);
  return (
    <dialog ref={ref} className="modal" aria-label={label} onClose={onClose}>
      {children}
    </dialog>
  );
}
