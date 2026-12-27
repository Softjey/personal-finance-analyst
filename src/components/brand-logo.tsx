import { cn } from "@/lib/utils";

/** The app's mark: three bars on the brand colour. */
export function BrandLogo({ size = 18, className }: { size?: number; className?: string }) {
  return (
    <span className={cn("grid size-8 flex-none place-items-center rounded-[9px] bg-primary", className)}>
      <svg width={size} height={size} viewBox="0 0 18 18" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M3 14V9M9 14V4M15 14v-6" />
      </svg>
    </span>
  );
}
