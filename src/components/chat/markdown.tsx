"use client";

import Link from "next/link";
import { memo } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { useI18n } from "@/lib/i18n-context";
import { cn } from "@/lib/utils";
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
    img: ({ alt }) => <span className="text-ui text-muted-foreground">{t("chat.image.blocked", { alt: alt ?? "" })}</span>,
    table: ({ children }) => (
      <div className="overflow-x-auto" tabIndex={0}>
        <table>{children}</table>
      </div>
    ),
  };
  return (
    <div
      className={cn(
        "flex min-w-0 flex-col gap-2.5",
        "[&_h1]:text-base [&_h2]:text-base [&_h3]:text-base [&_h4]:text-base [&_h1]:font-bold [&_h2]:font-bold [&_h3]:font-bold [&_h4]:font-bold",
        "[&_ul]:list-disc [&_ul]:pl-[22px] [&_ol]:list-decimal [&_ol]:pl-[22px] [&_a]:text-primary [&_a]:underline",
        "[&_blockquote]:border-l-3 [&_blockquote]:pl-3 [&_code]:font-mono",
        "[&_pre]:max-h-[260px] [&_pre]:overflow-auto [&_pre]:rounded-lg [&_pre]:bg-line-soft [&_pre]:p-2.5 [&_pre]:text-xs [&_pre]:leading-normal",
        "[&_table]:w-full [&_table]:border-collapse [&_table]:text-ui [&_td]:border-t [&_td]:border-line-soft [&_td]:px-2 [&_td]:py-3 [&_td]:[overflow-wrap:normal] [&_th]:px-2 [&_th]:py-2.5 [&_th]:text-left [&_th]:text-2xs [&_th]:font-semibold [&_th]:tracking-[0.06em] [&_th]:text-faint [&_th]:uppercase [&_th]:[overflow-wrap:normal]"
      )}
    >
      <ReactMarkdown remarkPlugins={[remarkGfm]} skipHtml components={components}>
        {text}
      </ReactMarkdown>
    </div>
  );
});
