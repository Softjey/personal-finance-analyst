import { LogoIcon } from "@/components/icons";
import { cn } from "@/lib/utils";

/** The app's mark: three bars on the brand colour. */
export function BrandLogo({ size = 16, className }: { size?: number; className?: string }) {
  return (
    <span className={cn("grid size-8 flex-none place-items-center rounded-md bg-primary text-primary-foreground", className)}>
      <LogoIcon size={size} />
    </span>
  );
}
