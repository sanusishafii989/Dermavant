import { SelectHTMLAttributes, forwardRef } from "react";
import { twMerge } from "tailwind-merge";

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  error?: boolean;
}

export const Select = forwardRef<HTMLSelectElement, SelectProps>(
  ({ className, error, ...props }, ref) => {
    return (
      <select
        className={twMerge(
          "flex h-10 w-full items-center justify-between rounded-xl border border-input bg-input px-3 py-2 text-sm text-primary transition-colors placeholder:text-muted focus:border-accent-cyan focus:outline-none focus:ring-2 focus:ring-teal-500/25 disabled:cursor-not-allowed disabled:opacity-50",
          error ? "border-danger focus:ring-rose-500/25" : "border-border",
          className
        )}
        ref={ref}
        {...props}
      />
    );
  }
);
Select.displayName = "Select";
