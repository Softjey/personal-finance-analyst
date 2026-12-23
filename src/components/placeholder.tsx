"use client";

import { useI18n } from "@/lib/i18n-context";

export function Placeholder({ messageKey }: { messageKey: string }) {
  const { t } = useI18n();
  return (
    <section className="card">
      <p className="sub">{t(messageKey)}</p>
    </section>
  );
}
