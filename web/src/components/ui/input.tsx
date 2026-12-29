import type { InputHTMLAttributes } from "react";
import { cn } from "./cn";

export function Input({ className, autoFocus, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      autoFocus={autoFocus}
      // React leaves autoFocus out of the page, and a dialog looks for it (dialog.tsx).
      data-autofocus={autoFocus || undefined}
      className={cn(
        "h-10 w-full rounded-lg border border-input bg-card px-3 text-sm placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
        className,
      )}
      {...props}
    />
  );
}

export function Select({ className, ...props }: InputHTMLAttributes<HTMLSelectElement> & { children: React.ReactNode }) {
  return <select className={cn("h-10 w-full rounded-lg border border-input bg-card px-3 text-sm", className)} {...props} />;
}

export function Label({ className, ...props }: React.LabelHTMLAttributes<HTMLLabelElement>) {
  return <label className={cn("block text-sm font-medium", className)} {...props} />;
}
