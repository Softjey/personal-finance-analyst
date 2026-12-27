/** Label and value lines of an opened item; a line without a value is left out. */
import type { ReactNode } from "react";

export function Facts({ items }: { items: [label: string, value: ReactNode][] }) {
  return (
    <dl className="flex-none">
      {items
        .filter(([, value]) => value !== null && value !== undefined && value !== "" && value !== false)
        .map(([label, value]) => (
          <div key={label} className="flex min-h-9 items-center justify-between gap-4 border-b py-1.5 text-ui">
            <dt className="flex-none text-muted-foreground">{label}</dt>
            <dd className="min-w-0 text-right font-medium [overflow-wrap:anywhere]">{value}</dd>
          </div>
        ))}
    </dl>
  );
}
