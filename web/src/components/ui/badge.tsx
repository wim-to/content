import { cn } from "./cn";

/**
 * A count or a word on a part, such as how many are in a view of the switch: shadcn/ui's badge,
 * the neutral one (secondary), toned and sized as shadcn/ui does it inside a tabs list.
 */
export function Badge({ className, ...props }: React.ComponentProps<"span">) {
  return (
    <span
      {...props}
      className={cn(
        "inline-flex h-5 min-w-5 w-fit shrink-0 items-center justify-center rounded-full bg-muted-foreground/30 px-1 text-xs font-medium whitespace-nowrap text-secondary-foreground tabular-nums",
        className,
      )}
    />
  );
}
