import type { ReactNode } from "react";
import { AlertTriangle, CheckCircle2, Info, Loader2, X } from "lucide-react";

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`card ${className}`}>{children}</div>;
}

export function StatCard({
  label,
  value,
  sub,
  icon,
  tone = "default",
}: {
  label: string;
  value: string;
  sub?: string;
  icon?: ReactNode;
  tone?: "default" | "green" | "amber" | "red" | "violet";
}) {
  const toneRing: Record<string, string> = {
    default: "text-accent bg-accent/10",
    green: "text-accent-green bg-accent-green/10",
    amber: "text-accent-amber bg-accent-amber/10",
    red: "text-accent-red bg-accent-red/10",
    violet: "text-accent-violet bg-accent-violet/10",
  };
  return (
    <Card className="card-pad flex items-start gap-4">
      {icon && <div className={`rounded-xl p-2.5 ${toneRing[tone]}`}>{icon}</div>}
      <div className="min-w-0">
        <div className="label">{label}</div>
        <div className="mt-1 truncate text-2xl font-semibold tracking-tight text-slate-100">{value}</div>
        {sub && <div className="muted mt-1 text-xs">{sub}</div>}
      </div>
    </Card>
  );
}

export function Badge({
  children,
  tone = "default",
}: {
  children: ReactNode;
  tone?: "default" | "green" | "amber" | "red" | "violet" | "blue";
}) {
  const tones: Record<string, string> = {
    default: "bg-white/5 text-slate-300 border-white/10",
    green: "bg-accent-green/10 text-accent-green border-accent-green/20",
    amber: "bg-accent-amber/10 text-accent-amber border-accent-amber/20",
    red: "bg-accent-red/10 text-accent-red border-accent-red/20",
    violet: "bg-accent-violet/10 text-accent-violet border-accent-violet/20",
    blue: "bg-accent/10 text-accent border-accent/20",
  };
  return (
    <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium ${tones[tone]}`}>
      {children}
    </span>
  );
}

export function Spinner({ label }: { label?: string }) {
  return (
    <div className="muted flex items-center gap-2 text-sm">
      <Loader2 size={16} className="animate-spin" />
      {label ?? "Loading..."}
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon?: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 px-6 py-14 text-center">
      {icon && <div className="rounded-2xl bg-white/5 p-3 text-slate-400">{icon}</div>}
      <div className="text-base font-medium text-slate-200">{title}</div>
      {description && <div className="muted max-w-md text-sm">{description}</div>}
      {action}
    </div>
  );
}

export function ErrorBanner({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="flex items-start gap-3 rounded-xl border border-accent-red/30 bg-accent-red/10 px-4 py-3 text-sm text-red-200">
      <AlertTriangle size={18} className="mt-0.5 shrink-0" />
      <div className="flex-1 break-words">{message}</div>
      {onRetry && (
        <button className="btn-ghost px-2 py-1 text-xs" onClick={onRetry}>
          Retry
        </button>
      )}
    </div>
  );
}

export function InfoNote({ children, tone = "info" }: { children: ReactNode; tone?: "info" | "warn" | "ok" }) {
  const styles = {
    info: "border-accent/25 bg-accent/5 text-sky-100",
    warn: "border-accent-amber/30 bg-accent-amber/10 text-amber-100",
    ok: "border-accent-green/30 bg-accent-green/10 text-emerald-100",
  };
  const Icon = tone === "warn" ? AlertTriangle : tone === "ok" ? CheckCircle2 : Info;
  return (
    <div className={`flex items-start gap-2.5 rounded-xl border px-4 py-3 text-sm ${styles[tone]}`}>
      <Icon size={17} className="mt-0.5 shrink-0" />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

export function ProgressBar({ value, tone = "blue" }: { value: number; tone?: "blue" | "green" | "amber" | "red" }) {
  const colors = {
    blue: "bg-accent",
    green: "bg-accent-green",
    amber: "bg-accent-amber",
    red: "bg-accent-red",
  };
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-white/10">
      <div
        className={`h-full rounded-full transition-all duration-300 ${colors[tone]}`}
        style={{ width: `${Math.max(0, Math.min(100, value))}%` }}
      />
    </div>
  );
}

export function Modal({
  title,
  children,
  onClose,
  wide = false,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  wide?: boolean;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm" onMouseDown={onClose}>
      <div
        className={`card fade-in flex max-h-[88vh] w-full flex-col overflow-hidden ${wide ? "max-w-4xl" : "max-w-xl"}`}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-white/5 px-5 py-4">
          <h2 className="text-base font-semibold text-slate-100">{title}</h2>
          <button className="btn-ghost p-1.5" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>
        <div className="overflow-y-auto px-5 py-4">{children}</div>
      </div>
    </div>
  );
}

export function Checkbox({
  checked,
  onChange,
  label,
  disabled = false,
  indeterminate = false,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  label?: ReactNode;
  disabled?: boolean;
  indeterminate?: boolean;
}) {
  return (
    <label className="inline-flex cursor-pointer items-center gap-2 text-sm">
      <input
        type="checkbox"
        className="h-4 w-4 rounded border-white/20 bg-ink-950 accent-sky-400"
        checked={checked}
        disabled={disabled}
        ref={(el) => {
          if (el) el.indeterminate = indeterminate;
        }}
        onChange={(e) => onChange(e.target.checked)}
      />
      {label && <span className="select-none">{label}</span>}
    </label>
  );
}

export function Pagination({
  page,
  pageSize,
  total,
  onPage,
}: {
  page: number;
  pageSize: number;
  total: number;
  onPage: (page: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (total <= pageSize) return null;
  return (
    <div className="flex items-center justify-between px-1 pt-3 text-xs text-slate-400">
      <span>
        Page {page + 1} of {pages} ({total.toLocaleString()} items)
      </span>
      <div className="flex gap-2">
        <button className="btn-secondary px-2.5 py-1 text-xs" disabled={page <= 0} onClick={() => onPage(page - 1)}>
          Previous
        </button>
        <button className="btn-secondary px-2.5 py-1 text-xs" disabled={page + 1 >= pages} onClick={() => onPage(page + 1)}>
          Next
        </button>
      </div>
    </div>
  );
}
