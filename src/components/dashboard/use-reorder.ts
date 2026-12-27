"use client";

/** Dragging a block by its handle, with a mouse or a finger; the arrow keys move it one place. */
import { useState, type ButtonHTMLAttributes } from "react";

const EDGE = 80;

export function useReorder(ids: readonly string[], move: (id: string, to: number) => void) {
  const [drag, setDrag] = useState<{ id: string; over: string } | null>(null);

  const handle = (id: string): ButtonHTMLAttributes<HTMLButtonElement> => ({
    onPointerDown: (event) => {
      if (event.button !== 0) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      setDrag({ id, over: id });
    },
    onPointerMove: (event) => {
      if (!drag) return;
      if (event.clientY < EDGE) window.scrollBy(0, -16);
      else if (event.clientY > window.innerHeight - EDGE) window.scrollBy(0, 16);
      const over = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>("[data-drag-id]")?.dataset.dragId;
      if (over && over !== drag.over) setDrag({ id: drag.id, over });
    },
    onPointerUp: () => {
      if (drag && drag.over !== drag.id) move(drag.id, ids.indexOf(drag.over));
      setDrag(null);
    },
    onPointerCancel: () => setDrag(null),
    onKeyDown: (event) => {
      const by = event.key === "ArrowUp" || event.key === "ArrowLeft" ? -1 : event.key === "ArrowDown" || event.key === "ArrowRight" ? 1 : 0;
      if (!by) return;
      event.preventDefault();
      move(id, ids.indexOf(id) + by);
      // The block is drawn anew in its place; the handle keeps the focus.
      const button = event.currentTarget;
      requestAnimationFrame(() => button.focus());
    },
  });

  return { handle, dragged: drag?.id ?? null, target: drag && drag.over !== drag.id ? drag.over : null };
}
