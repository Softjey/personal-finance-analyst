"use client";

/**
 * A dialog on a computer, a sheet from the bottom on a phone. `variant="panel"` is the one for details:
 * a panel on the right of a computer screen. Classes do the switching, so nothing jumps on load.
 */
import { ArrowLeftIcon, XIcon } from "lucide-react";
import { Dialog as Primitive } from "radix-ui";
import type { ComponentProps, ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n-context";
import { useReturnFocus } from "@/lib/use-return-focus";
import { cn } from "@/lib/utils";

export interface ResponsiveDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Names the dialog; shown as its heading unless `header` replaces it. */
  title: string;
  /** Drawn instead of the heading, for details that start with a name and a sum. */
  header?: ReactNode;
  variant?: "dialog" | "panel";
  /** The width of the centred dialog: 440px, 520px or 760px. */
  size?: "sm" | "md" | "lg";
  /** A way back to what this was opened from. */
  onBack?: () => void;
  /** Stays at the bottom while the rest scrolls. */
  footer?: ReactNode;
  className?: string;
  children: ReactNode;
}

const widths = { sm: "md:w-[440px]", md: "md:w-[520px]", lg: "md:w-[760px]" };
const iconButton = "size-9 flex-none rounded-lg text-muted-foreground max-md:size-11";

/** Mounts only while open, so that it sees what had the focus before. */
function Body({ onCloseAutoFocus, ...props }: ComponentProps<typeof Primitive.Content>) {
  return <Primitive.Content {...props} onCloseAutoFocus={useReturnFocus(onCloseAutoFocus)} />;
}

export function ResponsiveDialog({ open, onOpenChange, title, header, variant = "dialog", size = "sm", onBack, footer, className, children }: ResponsiveDialogProps) {
  const { t } = useI18n();
  return (
    <Primitive.Root open={open} onOpenChange={onOpenChange}>
      <Primitive.Portal>
        <Primitive.Overlay className="fixed inset-0 z-50 bg-scrim" />
        <Body
          data-slot="responsive-dialog"
          aria-describedby={undefined}
          className={cn(
            "fixed z-50 flex flex-col bg-popover text-popover-foreground shadow-dialog outline-none",
            "max-md:inset-x-0 max-md:bottom-0 max-md:max-h-[92dvh] max-md:rounded-t-sheet",
            variant === "panel"
              ? "md:inset-y-0 md:right-0 md:w-[min(420px,100vw)]"
              : // Centred without a transform, so that fixed things inside still sit on the screen.
                cn("md:inset-0 md:m-auto md:h-fit md:max-h-[calc(100dvh-48px)] md:max-w-[calc(100vw-48px)] md:rounded-card", widths[size]),
            className
          )}
        >
          <div className="flex flex-none items-start justify-between gap-3 px-6 pt-5 pb-3.5 max-md:px-4 max-md:pt-3">
            {onBack && (
              <Button variant="ghost" size="icon" className={cn(iconButton, "-ml-2")} aria-label={t("shared.back")} onClick={onBack}>
                <ArrowLeftIcon aria-hidden="true" className="size-4.5" />
              </Button>
            )}
            <div className="min-w-0 flex-1 self-center">
              <Primitive.Title className={header ? "sr-only" : "text-lg font-semibold"}>{title}</Primitive.Title>
              {header}
            </div>
            <Primitive.Close asChild>
              <Button variant="ghost" size="icon" className={cn(iconButton, "-mr-2")} aria-label={t("shared.close")}>
                <XIcon aria-hidden="true" className="size-4.5" />
              </Button>
            </Primitive.Close>
          </div>
          <div className={cn("flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto px-6 max-md:px-4", !footer && "pb-6")}>{children}</div>
          {footer && <div className="flex flex-none gap-2 px-6 pt-3.5 pb-6 max-md:px-4">{footer}</div>}
        </Body>
      </Primitive.Portal>
    </Primitive.Root>
  );
}

/** The two buttons of a footer: the second is the one that goes on. */
export const dialogButton = "min-h-11 flex-1 rounded-lg text-sm font-medium";
