import { ReactNode } from "react";
import { AlertCircle, CheckCircle2, Info, AlertTriangle, X } from "lucide-react";
import { twMerge } from "tailwind-merge";

export type AlertVariant = "success" | "warning" | "danger" | "info";

export interface StatusAlertProps {
  title: string;
  description?: ReactNode;
  variant?: AlertVariant;
  className?: string;
  onDismiss?: () => void;
}

export function StatusAlert({ title, description, variant = "info", className, onDismiss }: StatusAlertProps) {
  const Icon = {
    success: CheckCircle2,
    warning: AlertTriangle,
    danger: AlertCircle,
    info: Info,
  }[variant];

  const variantStyles = {
    success: "bg-success-bg text-success-text border-emerald-500/25",
    warning: "bg-warning-bg text-warning-text border-amber-500/25",
    danger: "bg-danger-bg text-danger-text border-rose-500/25",
    info: "bg-info-bg text-info-text border-sky-500/25",
  }[variant];

  const iconStyles = {
    success: "text-success",
    warning: "text-warning",
    danger: "text-danger",
    info: "text-info",
  }[variant];

  return (
    <div className={twMerge("relative flex w-full gap-3 rounded-xl border p-4", variantStyles, className)}>
      <Icon className={twMerge("mt-0.5 h-5 w-5 shrink-0", iconStyles)} />
      <div className="min-w-0 flex-1">
        <h5 className="font-medium leading-snug tracking-tight">{title}</h5>
        {description && (
          <div className="mt-1.5 text-sm leading-relaxed opacity-90">
            {description}
          </div>
        )}
      </div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          className="absolute right-3 top-3 rounded-md p-1 opacity-70 transition-opacity hover:opacity-100 focus:outline-none focus:ring-2 focus:ring-teal-500/30"
        >
          <X className="h-4 w-4" />
          <span className="sr-only">Close alert</span>
        </button>
      )}
    </div>
  );
}
