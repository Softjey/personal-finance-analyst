/**
 * What an own chart draws: a tree of plain elements made by untrusted code. Everything here treats it
 * as hostile: only listed tags and attributes pass, nothing that can run code, navigate or load a
 * file exists in the list, and it is shown in a frame without scripts. Safe on server and client.
 */
export interface ChartNode {
  tag: string;
  attrs?: Record<string, string>;
  children?: (ChartNode | string)[];
}

export const TREE_LIMITS = { nodes: 5000, depth: 24, chars: 500_000, value: 50_000 };

/** No `a`, `image`, `use`, `foreignObject`, `style`, `script`, `img`, `iframe`, form or media tags. */
const TAGS = new Set(
  ("svg g rect circle ellipse line polyline polygon path text tspan title desc defs linearGradient radialGradient stop clipPath " +
    "div span p table caption thead tbody tfoot tr th td ul ol li strong em b small h3 h4 br").split(" ")
);

/** No `href`, `src`, event handlers or anything that names a resource. */
const ATTRIBUTES = new Set(
  ("x y x1 y1 x2 y2 cx cy r rx ry d points width height viewBox preserveAspectRatio transform fill stroke stroke-width " +
    "stroke-dasharray stroke-dashoffset stroke-linecap stroke-linejoin opacity fill-opacity stroke-opacity text-anchor " +
    "dominant-baseline font-size font-weight dx dy offset stop-color stop-opacity gradientUnits gradientTransform " +
    "clip-path id style colspan rowspan role aria-label").split(" ")
);

export class ChartTreeError extends Error {}

/** A `url()` may only point inside the drawing; escapes and comments could hide one. */
const loadsSomething = (value: string): boolean =>
  /\\|\/\*|@|image-set|expression|src\s*\(/i.test(value) || /url/i.test(value.replace(/url\(#[A-Za-z][\w-]*\)/g, ""));

export const sanitizeTree = (value: unknown): ChartNode => {
  let nodes = 0;
  let chars = 0;
  const count = (length: number) => {
    chars += length;
    if (chars > TREE_LIMITS.chars) throw new ChartTreeError("The drawing is too large. Draw fewer points.");
  };
  const element = (input: unknown, depth: number): ChartNode => {
    if (++nodes > TREE_LIMITS.nodes) throw new ChartTreeError(`Too many elements (limit ${TREE_LIMITS.nodes}). Draw fewer points.`);
    if (depth > TREE_LIMITS.depth) throw new ChartTreeError("The elements are nested too deeply.");
    if (!input || typeof input !== "object" || Array.isArray(input)) throw new ChartTreeError("An element must be {tag, attrs, children}.");
    const { tag, attrs, children } = input as { tag?: unknown; attrs?: unknown; children?: unknown };
    if (typeof tag !== "string" || !TAGS.has(tag)) throw new ChartTreeError(`Tag not allowed: ${String(tag).slice(0, 40)}`);
    const node: ChartNode = { tag };
    if (attrs !== undefined && attrs !== null) {
      if (typeof attrs !== "object" || Array.isArray(attrs)) throw new ChartTreeError("attrs must be an object.");
      const clean: Record<string, string> = {};
      for (const [name, raw] of Object.entries(attrs as object)) {
        if (raw === null || raw === undefined || raw === false) continue;
        if (!ATTRIBUTES.has(name)) throw new ChartTreeError(`Attribute not allowed: ${name.slice(0, 40)}`);
        if (typeof raw !== "string" && !(typeof raw === "number" && Number.isFinite(raw))) {
          throw new ChartTreeError(`Attribute ${name} must be a text or a finite number (NaN usually means empty data).`);
        }
        const text = String(raw);
        if (text.length > TREE_LIMITS.value) throw new ChartTreeError(`Attribute ${name} is too long.`);
        if (loadsSomething(text)) throw new ChartTreeError(`Attribute ${name} may not load anything: only url(#id) is allowed.`);
        count(text.length + name.length);
        clean[name] = text;
      }
      if (Object.keys(clean).length) node.attrs = clean;
    }
    if (children !== undefined && children !== null) {
      if (!Array.isArray(children)) throw new ChartTreeError("children must be a list.");
      node.children = [];
      for (const child of children) {
        if (child === null || child === undefined || child === false) continue;
        if (typeof child === "string" || typeof child === "number") {
          const text = String(child).slice(0, 2000);
          count(text.length);
          node.children.push(text);
        } else node.children.push(element(child, depth + 1));
      }
    }
    return node;
  };
  return element(value, 0);
};

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const escape = (text: string): string => text.replace(/[&<>"']/g, (char) => ESCAPES[char]!);

const VOID = new Set(["br"]);

/** Checks again, so that nothing unsanitized can ever become markup. */
export const toMarkup = (tree: ChartNode): string => {
  const write = ({ tag, attrs, children }: ChartNode): string => {
    const open = `<${tag}${Object.entries(attrs ?? {})
      .map(([name, value]) => ` ${name}="${escape(value)}"`)
      .join("")}>`;
    if (VOID.has(tag)) return open;
    return `${open}${(children ?? []).map((child) => (typeof child === "string" ? escape(child) : write(child))).join("")}</${tag}>`;
  };
  return write(sanitizeTree(tree));
};

/** The words of a drawing, for assistants and screens that show no picture. */
export const textOf = (node: ChartNode | string): string =>
  typeof node === "string" ? node : (node.children ?? []).map(textOf).filter(Boolean).join(" ");

/** Series colours a chart refers to as var(--c1) … var(--c8), with --fg, --muted, --grid, --good, --bad. */
const THEMES = {
  light: "--fg:#17211f;--muted:#66736f;--grid:#e6eae8;--good:#0f766e;--bad:#dc2626;--c1:#0f766e;--c2:#2563eb;--c3:#d97706;--c4:#7c3aed;--c5:#db2777;--c6:#0891b2;--c7:#65a30d;--c8:#64748b",
  dark: "--fg:#e8eeec;--muted:#98a6a1;--grid:#2c3532;--good:#2dd4bf;--bad:#f87171;--c1:#2dd4bf;--c2:#60a5fa;--c3:#fbbf24;--c4:#a78bfa;--c5:#f472b6;--c6:#22d3ee;--c7:#a3e635;--c8:#94a3b8",
};

const STYLE =
  "html,body{margin:0;padding:0;background:transparent;color:var(--fg);font:13px/1.4 Onest,system-ui,-apple-system,sans-serif}" +
  "svg{display:block;max-width:100%;height:auto;fill:currentColor}table{border-collapse:collapse;width:100%}" +
  "th,td{text-align:left;padding:4px 8px 4px 0;border-bottom:1px solid var(--grid)}ul,ol{margin:0;padding-left:18px}p,h3,h4{margin:0 0 6px}";

/** The whole page of the chart's frame. It forbids everything but its own styles. */
export const frameDocument = (tree: ChartNode, theme: "light" | "dark"): string =>
  '<!doctype html><html><head><meta charset="utf-8">' +
  '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; base-uri \'none\'; form-action \'none\'">' +
  `<style>:root{color-scheme:${theme};${THEMES[theme]}}${STYLE}</style></head><body>${toMarkup(tree)}</body></html>`;
