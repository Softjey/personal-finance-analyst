"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

const distanceToEnd = () => document.documentElement.scrollHeight - window.innerHeight - window.scrollY;

/**
 * Where "the newest" is: the end of the page, but the top of an import review that closes the
 * conversation. Its questions and its result ("saved, open the overview") are at the top.
 */
const newest = () => {
  const end = document.documentElement.scrollHeight;
  const review = [...document.querySelectorAll(".chat-draft")].at(-1);
  const message = [...document.querySelectorAll(".chat-message")].at(-1);
  if (!review || (message && review.compareDocumentPosition(message) & Node.DOCUMENT_POSITION_FOLLOWING)) return end;
  return Math.min(end, review.getBoundingClientRect().top + window.scrollY - 12);
};

/**
 * Keeps the newest text in view while the reader is at the bottom of the page, and leaves the
 * page alone as soon as they scroll up.
 */
export const useFollow = (content: unknown, enabled: boolean) => {
  const stick = useRef(true);
  const lastY = useRef(0);
  const [behind, setBehind] = useState(false);

  useEffect(() => {
    const onScroll = () => {
      const y = window.scrollY;
      const distance = distanceToEnd();
      if (y < lastY.current - 1) stick.current = false;
      if (distance < 40) stick.current = true;
      lastY.current = y;
      setBehind(!stick.current && distance > 200);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const jump = useCallback(() => {
    stick.current = true;
    setBehind(false);
    window.scrollTo({ top: document.documentElement.scrollHeight });
    lastY.current = window.scrollY;
  }, []);

  useLayoutEffect(() => {
    if (!enabled || !stick.current) return;
    // The reader may have scrolled up before the scroll event reached us: check the position itself.
    if (window.scrollY < lastY.current - 1 && distanceToEnd() >= 40) {
      stick.current = false;
      return;
    }
    window.scrollTo({ top: newest() });
    lastY.current = window.scrollY;
  }, [content, enabled]);

  return { behind, jump };
};
