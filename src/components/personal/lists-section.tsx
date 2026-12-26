"use client";

/** Accounts that are not imported, and the notes the assistant reads. */
import { useState } from "react";
import { useAccountOnly } from "@/components/manual/client";
import { Field } from "@/components/manual/fields";
import type { PersonalData, usePersonal } from "@/components/personal/use-personal";
import { useI18n } from "@/lib/i18n-context";

type Props = { data: PersonalData; apply: ReturnType<typeof usePersonal>["apply"]; busy: boolean };

export function AccountsSection({ data, apply, busy }: Props) {
  const { t } = useI18n();
  const accountOnly = useAccountOnly();
  const [name, setName] = useState("");
  const [digits, setDigits] = useState("");
  const valid = name.trim() !== "" && (digits.replace(/\D/g, "") === "" || digits.replace(/\D/g, "").length >= 4);

  return (
    <section className="card personal-section">
      <h2>{t("rules.accounts.title")}</h2>
      <p className="sub">{t("rules.accounts.hint")}</p>
      <ul className="edit-list">
        {data.ownAccounts.map((account) => (
          <li key={account.id}>
            <span className="edit-name">
              <strong>{account.name}</strong>
              <span className="sub">{account.digits ? t("rules.accounts.ends", { digits: account.digits.slice(-4) }) : t("rules.accounts.byName")}</span>
            </span>
            <button
              type="button"
              className="btn small"
              disabled={busy}
              aria-label={t("edit.deleteRow", { name: account.name })}
              onClick={() => accountOnly(() => void apply({ type: "accounts.delete", ids: [account.id] }, t("rules.deleted")))}
            >
              {t("edit.delete")}
            </button>
          </li>
        ))}
      </ul>
      <form
        className="edit-form personal-form"
        onSubmit={(event) => {
          event.preventDefault();
          accountOnly(
            () =>
              void apply({ type: "accounts.create", items: [{ name, digits }] }, t("rules.saved")).then((ok) => {
                if (!ok) return;
                setName("");
                setDigits("");
              })
          );
        }}
      >
        <div className="edit-grid">
          <Field label={t("rules.accounts.name")}>
            <input required maxLength={80} value={name} onChange={(event) => setName(event.target.value)} />
          </Field>
          <Field label={t("rules.accounts.digits")}>
            <input inputMode="numeric" maxLength={64} value={digits} onChange={(event) => setDigits(event.target.value)} />
          </Field>
        </div>
        <div className="chips">
          <button type="submit" className="btn" disabled={busy || !valid}>
            {t("rules.accounts.add")}
          </button>
        </div>
      </form>
    </section>
  );
}

export function MemorySection({ data, apply, busy }: Props) {
  const { t } = useI18n();
  const accountOnly = useAccountOnly();
  const [text, setText] = useState("");
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);

  return (
    <section className="card personal-section">
      <h2>{t("rules.memory.title")}</h2>
      <p className="sub">{t("rules.memory.hint")}</p>
      <ul className="edit-list">
        {data.memory.map((note) => (
          <li key={note.id} className="personal-item">
            {editing?.id === note.id ? (
              <form
                className="edit-form personal-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  void apply({ type: "memory.update", items: [editing] }, t("rules.saved")).then((ok) => ok && setEditing(null));
                }}
              >
                <textarea maxLength={500} rows={3} aria-label={t("rules.memory.title")} value={editing.text} onChange={(event) => setEditing({ id: note.id, text: event.target.value })} />
                <div className="chips">
                  <button type="submit" className="btn primary" disabled={busy || !editing.text.trim()}>
                    {t("edit.save")}
                  </button>
                  <button type="button" className="btn" onClick={() => setEditing(null)}>
                    {t("edit.cancel")}
                  </button>
                </div>
              </form>
            ) : (
              <>
                <span className="edit-name">{note.text}</span>
                <span className="chips">
                  <button type="button" className="btn small" aria-label={t("edit.editRow", { name: note.text })} onClick={() => accountOnly(() => setEditing({ id: note.id, text: note.text }))}>
                    {t("edit.edit")}
                  </button>
                  <button
                    type="button"
                    className="btn small"
                    disabled={busy}
                    aria-label={t("edit.deleteRow", { name: note.text })}
                    onClick={() => accountOnly(() => void apply({ type: "memory.delete", ids: [note.id] }, t("rules.deleted")))}
                  >
                    {t("edit.delete")}
                  </button>
                </span>
              </>
            )}
          </li>
        ))}
      </ul>
      <form
        className="edit-form personal-form"
        onSubmit={(event) => {
          event.preventDefault();
          accountOnly(() => void apply({ type: "memory.add", texts: [text] }, t("rules.saved")).then((ok) => ok && setText("")));
        }}
      >
        <textarea maxLength={500} rows={2} aria-label={t("rules.memory.add")} placeholder={t("rules.memory.example")} value={text} onChange={(event) => setText(event.target.value)} />
        <div className="chips">
          <button type="submit" className="btn" disabled={busy || !text.trim()}>
            {t("rules.memory.add")}
          </button>
        </div>
      </form>
    </section>
  );
}
