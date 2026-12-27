import { useState } from "react";

/**
 * For a Radix dialog opened without a Trigger: puts the focus back where it was, as the browser's own
 * dialog does. Call it in a component that mounts only while the dialog is open.
 */
export function useReturnFocus(onCloseAutoFocus?: (event: Event) => void): (event: Event) => void {
  const [opener] = useState(() => (typeof document === "undefined" ? null : (document.activeElement as HTMLElement | null)));
  return (event) => {
    onCloseAutoFocus?.(event);
    if (event.defaultPrevented || !opener?.isConnected) return;
    event.preventDefault();
    opener.focus();
  };
}
