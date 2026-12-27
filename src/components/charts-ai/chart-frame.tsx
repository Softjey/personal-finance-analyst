"use client";

/**
 * Shows what an own chart drew: the same component in the app and in the MCP app. The frame has no
 * `allow-scripts`, so nothing in it can run; its page also forbids every load. `allow-same-origin` only
 * lets this component measure its height.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { frameDocument, type ChartNode } from "@/lib/charts/tree";

const initialHeight = (tree: ChartNode): number => {
  const height = Number(tree.attrs?.height);
  return tree.tag === "svg" && height > 0 ? Math.min(height, 1200) : 240;
};

export function ChartFrame({ tree, title, theme = "light" }: { tree: ChartNode; title: string; theme?: "light" | "dark" }) {
  const page = useMemo(() => frameDocument(tree, theme), [tree, theme]);
  const frame = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(() => initialHeight(tree));

  const [loads, setLoads] = useState(0);
  useEffect(() => {
    const body = frame.current?.contentDocument?.body;
    if (!body || !loads) return;
    const measure = () => body.scrollHeight > 0 && setHeight(Math.min(body.scrollHeight, 1200));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(body);
    return () => observer.disconnect();
  }, [loads]);

  return (
    <iframe
      ref={frame}
      title={title}
      sandbox="allow-same-origin"
      srcDoc={page}
      onLoad={() => setLoads((count) => count + 1)}
      style={{ display: "block", width: "100%", height, border: 0, background: "transparent" }}
    />
  );
}
