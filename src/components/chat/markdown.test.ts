import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LanguageProvider } from "@/lib/i18n-context";
import { Markdown } from "./markdown";

const render = (text: string) => renderToStaticMarkup(createElement(LanguageProvider, null, createElement(Markdown, { text })));

describe("Markdown", () => {
  it("renders tables", () => {
    expect(render("| a | b |\n|---|---|\n| 1 | 2 |")).toContain("<table>");
  });

  it("drops raw HTML", () => {
    const html = render('<script>alert(1)</script>\n\nhi <img src=x onerror=alert(1)> <iframe src="//e"></iframe>');
    expect(html).not.toMatch(/<script|<img|<iframe|onerror/);
  });

  it("never loads images, inline or by reference", () => {
    const html = render("![x](https://evil.example/?d=1) ![y][r]\n\n[r]: https://evil.example/p.png");
    expect(html).not.toContain("<img");
    expect(html).not.toContain("evil.example");
  });

  it("marks external links and disarms dangerous ones", () => {
    const html = render("[a](https://example.com) [b](javascript:alert(1)) [c](//evil.example) [d](/api/demo)");
    expect(html.match(/<a /g)).toHaveLength(1);
    expect(html).toContain('rel="noopener noreferrer nofollow"');
    expect(html).toContain("↗");
    expect(html).not.toContain("javascript:");
  });
});
