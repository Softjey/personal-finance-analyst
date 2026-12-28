import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { Slot } from "radix-ui";
import { cn } from "@/lib/utils";

/** `plain` is a button with no look of its own: a row, a name, an arrow that styles itself. */
const buttonVariants = cva("cursor-pointer outline-offset-2 disabled:cursor-default disabled:opacity-50", {
  variants: {
    variant: {
      default: "border border-primary bg-primary text-primary-foreground hover:bg-primary/90",
      outline: "border border-input bg-card text-foreground hover:bg-muted",
      chip: "border-0 bg-muted text-foreground hover:bg-border",
      accent: "border-0 bg-brand-soft text-primary hover:bg-brand-soft/70",
      link: "border-0 bg-transparent p-0 font-medium text-primary hover:underline",
      ghost: "border-0 bg-transparent text-muted-foreground hover:bg-muted hover:text-foreground",
      plain: "border-0 bg-transparent p-0 text-left",
      destructive: "border border-danger bg-danger text-white hover:bg-danger/90",
      quietDanger: "border border-transparent bg-transparent text-bad hover:bg-bad-soft",
    },
    size: {
      default: "inline-flex min-h-10 items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-center text-sm font-medium",
      sm: "inline-flex min-h-9 items-center justify-center gap-1.5 rounded-md px-3 py-1 text-ui font-medium max-md:min-h-10",
      lg: "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-md px-5 py-1.5 text-center text-sm font-medium",
      chip: "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold whitespace-nowrap max-md:min-h-11 max-md:justify-center",
      icon: "inline-grid size-10 flex-none place-items-center rounded-md p-0",
      none: "",
    },
  },
  defaultVariants: { variant: "outline", size: "default" },
});

function Button({
  className,
  variant,
  size,
  asChild = false,
  type,
  ...props
}: React.ComponentProps<"button"> & VariantProps<typeof buttonVariants> & { asChild?: boolean }) {
  const Comp = asChild ? Slot.Root : "button";
  return <Comp data-slot="button" className={cn(buttonVariants({ variant, size }), className)} type={asChild ? type : (type ?? "button")} {...props} />;
}

export { Button, buttonVariants };
