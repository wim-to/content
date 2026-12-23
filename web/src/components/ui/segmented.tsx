import * as T from "@radix-ui/react-toggle-group";
import { cn } from "./cn";

/** A small single choice (Theme, the reader's font…): shadcn/ui's tabs list, the chosen one raised. */
export function Segmented<T extends string>({
  value,
  onChange,
  options,
  label,
}: {
  value: T;
  onChange: (value: T) => void;
  options: { value: T; label: string }[];
  label: string;
}) {
  return (
    <T.Root
      type="single"
      value={value}
      onValueChange={(v) => v && onChange(v as T)}
      aria-label={label}
      className="inline-flex min-h-9 max-w-full flex-wrap items-stretch rounded-lg bg-muted p-[3px] text-muted-foreground"
    >
      {options.map((o) => (
        <T.Item
          key={o.value}
          value={o.value}
          className={cn(
            "inline-flex min-h-7.5 cursor-pointer items-center justify-center rounded-md px-2.5 text-sm sm:px-3 font-medium transition-colors hover:text-foreground",
            "data-[state=on]:bg-card data-[state=on]:text-foreground data-[state=on]:shadow-sm",
          )}
        >
          {o.label}
        </T.Item>
      ))}
    </T.Root>
  );
}
