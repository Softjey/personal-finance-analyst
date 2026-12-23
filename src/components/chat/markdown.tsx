"use client";

import Link from "next/link";
import { memo } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { useI18n } from "@/lib/i18n-context";
import { linkKind } from "./logic";

/**
 * The assistant's text may repeat things from statement files, so it is untrusted: no raw HTML,
 * no images (loading one would send data to its host) and links that leave the app are marked.
 */
export const Markdown = memo(function Markdown({ text }: { text: string }) {
  const { t } = useI18n();
  const components: Components = {
    a: ({ href, children }) => {
      const kind = linkKind(href);
      if (kind === "internal") return <Link href={href!}>{children}</Link>;
      if (kind === "none") return <span>{children}</span>;
      return (
        <a href={href} target="_blank" rel="noopener noreferrer nofollow" title={href}>
          {children}
          <span aria-hidden="true"> ↗</span>
          <span className="sr-only"> {t("chat.link.external")}</span>
        </a>
      );
    },
    img: ({ alt }) => <span className="sub">{t("chat.image.blocked", { alt: alt ?? "" })}</span>,
    table: ({ children }) => (
      <div className="table-wrap" tabIndex={0}>
        <table>{children}</table>
      </div>
    ),
  };
  return (
    <div className="chat-md">
      <ReactMarkdown remarkPlugins={[remarkGfm]} skipHtml components={components}>
        {text}
      </ReactMarkdown>
    </div>
  );
});
