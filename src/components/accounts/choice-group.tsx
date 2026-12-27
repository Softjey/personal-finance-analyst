"use client";

/** A few choices as equal buttons in a grid, the chosen one filled. Exactly one stays chosen. */
import { ToggleGroup } from "radix-ui";

export function ChoiceGroup<T extends string>({
  label,
  value,
  options,
  columns,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  columns: 2 | 3;
  onChange: (value: T) => void;
}) {
  return (
    <ToggleGroup.Root
      type="single"
      aria-label={label}
      value={value}
      onValueChange={(next) => next && onChange(next as T)}
      className={columns === 3 ? "grid grid-cols-3 gap-1.5" : "grid grid-cols-2 gap-1.5"}
    >
      {options.map((option) => (
        <ToggleGroup.Item
          key={option.value}
          value={option.value}
          className="min-h-9 min-w-0 cursor-pointer rounded-lg border-0 bg-muted px-2 text-ui font-medium text-foreground hover:bg-segment data-[state=on]:bg-primary data-[state=on]:text-primary-foreground max-md:min-h-11"
        >
          {option.label}
        </ToggleGroup.Item>
      ))}
    </ToggleGroup.Root>
  );
}
