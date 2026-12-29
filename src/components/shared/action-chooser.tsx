"use client";

/** The dialog of "+ Add" and of tapping a thing to change it: the assistants, and by hand. */
import { PencilIcon } from "lucide-react";
import Link from "next/link";
import { ResponsiveDialog } from "@/components/shared/responsive-dialog";
import { useI18n } from "@/lib/i18n-context";
import { cn } from "@/lib/utils";
import { AssistantActions, ChoiceChevron, ChoiceIcon, choiceRow, ChoiceText, type AssistantVerb } from "./assistant-actions";

export interface ActionChooserProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  verb: AssistantVerb;
  prompt: string;
  /** "By hand": give one of the two, or neither to leave it out. The dialog stays open for `onManual` to decide. */
  onManual?: () => void;
  manualHref?: string;
}

export function ActionChooser({ open, onOpenChange, title, verb, prompt, onManual, manualHref }: ActionChooserProps) {
  const { t } = useI18n();
  const close = () => onOpenChange(false);
  const look = cn(choiceRow, "bg-muted hover:bg-muted/70");
  const manual = (
    <>
      <ChoiceIcon>
        <PencilIcon aria-hidden="true" className="size-5" />
      </ChoiceIcon>
      <ChoiceText title={t("assistant.manual")} hint={t("assistant.manual.hint")} />
      <ChoiceChevron />
    </>
  );
  return (
    <ResponsiveDialog open={open} onOpenChange={onOpenChange} title={title}>
      <AssistantActions verb={verb} prompt={prompt} onNavigate={close} />
      {manualHref ? (
        <Link href={manualHref} className={look} onClick={close}>
          {manual}
        </Link>
      ) : (
        onManual && (
          <button type="button" className={look} onClick={onManual}>
            {manual}
          </button>
        )
      )}
    </ResponsiveDialog>
  );
}
