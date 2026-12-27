"use client";

/** Accounts that are not imported, and the notes the assistant reads. */
import { useState } from "react";
import { useAccountOnly } from "@/components/manual/client";
import { Chips, editList } from "@/components/bits";
import { editForm, editGrid, editInput, Field } from "@/components/manual/fields";
import { item, itemName, note as sub, section, sectionTitle } from "@/components/personal/styles";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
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
    <Card className={section}>
      <h2 className={sectionTitle}>{t("rules.accounts.title")}</h2>
      <p className={sub}>{t("rules.accounts.hint")}</p>
      <ul className={editList}>
        {data.ownAccounts.map((account) => (
          <li key={account.id} className={item}>
            <span className={`flex flex-col ${itemName}`}>
              <strong>{account.name}</strong>
              <span className={sub}>{account.digits ? t("rules.accounts.ends", { digits: account.digits.slice(-4) }) : t("rules.accounts.byName")}</span>
            </span>
            <Button
              
              disabled={busy}
              aria-label={t("edit.deleteRow", { name: account.name })}
              onClick={() => accountOnly(() => void apply({ type: "accounts.delete", ids: [account.id] }, t("rules.deleted")))}
            >
              {t("edit.delete")}
            </Button>
          </li>
        ))}
      </ul>
      <form
        className={editForm}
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
        <div className={editGrid}>
          <Field label={t("rules.accounts.name")}>
            <input className={editInput} required maxLength={80} value={name} onChange={(event) => setName(event.target.value)} />
          </Field>
          <Field label={t("rules.accounts.digits")}>
            <input className={editInput} inputMode="numeric" maxLength={64} value={digits} onChange={(event) => setDigits(event.target.value)} />
          </Field>
        </div>
        <Chips>
          <Button type="submit" disabled={busy || !valid}>
            {t("rules.accounts.add")}
          </Button>
        </Chips>
      </form>
    </Card>
  );
}

export function MemorySection({ data, apply, busy }: Props) {
  const { t } = useI18n();
  const accountOnly = useAccountOnly();
  const [text, setText] = useState("");
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);

  return (
    <Card className={section}>
      <h2 className={sectionTitle}>{t("rules.memory.title")}</h2>
      <p className={sub}>{t("rules.memory.hint")}</p>
      <ul className={editList}>
        {data.memory.map((note) => (
          <li key={note.id} className={item}>
            {editing?.id === note.id ? (
              <form
                className={editForm}
                onSubmit={(event) => {
                  event.preventDefault();
                  void apply({ type: "memory.update", items: [editing] }, t("rules.saved")).then((ok) => ok && setEditing(null));
                }}
              >
                <Textarea maxLength={500} rows={3} aria-label={t("rules.memory.title")} value={editing.text} onChange={(event) => setEditing({ id: note.id, text: event.target.value })} />
                <Chips>
                  <Button type="submit" variant="default" disabled={busy || !editing.text.trim()}>
                    {t("edit.save")}
                  </Button>
                  <Button onClick={() => setEditing(null)}>
                    {t("edit.cancel")}
                  </Button>
                </Chips>
              </form>
            ) : (
              <>
                <span className={itemName}>{note.text}</span>
                <span className="flex flex-wrap gap-2">
                  <Button aria-label={t("edit.editRow", { name: note.text })} onClick={() => accountOnly(() => setEditing({ id: note.id, text: note.text }))}>
                    {t("edit.edit")}
                  </Button>
                  <Button
                    
                    disabled={busy}
                    aria-label={t("edit.deleteRow", { name: note.text })}
                    onClick={() => accountOnly(() => void apply({ type: "memory.delete", ids: [note.id] }, t("rules.deleted")))}
                  >
                    {t("edit.delete")}
                  </Button>
                </span>
              </>
            )}
          </li>
        ))}
      </ul>
      <form
        className={editForm}
        onSubmit={(event) => {
          event.preventDefault();
          accountOnly(() => void apply({ type: "memory.add", texts: [text] }, t("rules.saved")).then((ok) => ok && setText("")));
        }}
      >
        <Textarea maxLength={500} rows={2} aria-label={t("rules.memory.add")} placeholder={t("rules.memory.example")} value={text} onChange={(event) => setText(event.target.value)} />
        <Chips>
          <Button type="submit" disabled={busy || !text.trim()}>
            {t("rules.memory.add")}
          </Button>
        </Chips>
      </form>
    </Card>
  );
}
