/**
 * Puts the keyboard back in the message box after the control that had it is gone. Not on touch
 * screens, where focusing would open the on-screen keyboard.
 */
export const focusComposer = () => {
  if (window.matchMedia("(pointer: coarse)").matches) return;
  // Later than the chat's 50 ms update throttle, so the box of a first message is already there.
  window.setTimeout(() => document.querySelector<HTMLElement>(".chat-composer textarea")?.focus({ preventScroll: true }), 150);
};
