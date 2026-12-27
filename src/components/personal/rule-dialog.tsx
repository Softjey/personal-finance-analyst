"use client";

/** "Always for this shop": a rule filled in from one row, to check and save. */
import { Notices } from "@/components/manual/client";
import { Modal } from "@/components/personal/modal";
import { RuleEditor, type RuleDraft } from "@/components/personal/rule-editor";
import { usePersonal } from "@/components/personal/use-personal";
import { useI18n } from "@/lib/i18n-context";

export function RuleDialog({ initial, onClose, onSaved }: { initial: RuleDraft; onClose: () => void; onSaved?: (rule: RuleDraft) => void }) {
  const { t } = useI18n();
  const { data, apply, busy } = usePersonal();
  return (
    <Modal label={t("rules.new")} onClose={onClose}>
      <h2 className="mb-2.5 text-2xl">{t("rules.new")}</h2>
      {data ? (
        <RuleEditor
          initial={initial}
          data={data}
          busy={busy}
          onCancel={onClose}
          onSave={(rule) =>
            void apply({ type: "rules.create", items: [rule] }, t("rules.saved")).then((ok) => {
              if (!ok) return;
              onSaved?.(rule);
              onClose();
            })
          }
        />
      ) : (
        <p className="text-ui text-muted-foreground">{t("rules.preview.loading")}</p>
      )}
      {/* The page's own notice is behind the dialog. */}
      <Notices />
    </Modal>
  );
}
