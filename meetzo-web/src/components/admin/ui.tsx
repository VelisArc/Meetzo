"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  Loader2,
  Search,
  X,
  type LucideIcon,
} from "lucide-react";
import type { Tone } from "./types";
import { useConfirmAction } from "./confirm";

/* ────────────────────────────────────────────────────────────────────────────
   Tokens
   ──────────────────────────────────────────────────────────────────────────── */

export const TONE_CLASS: Record<Tone, string> = {
  neutral: "border-black/10 bg-black/[0.03] text-primary-muted",
  info: "border-sky-500/20 bg-sky-500/10 text-sky-700",
  ok: "border-emerald-500/20 bg-emerald-500/10 text-emerald-700",
  warn: "border-amber-500/25 bg-amber-500/10 text-amber-700",
  danger: "border-rose-500/20 bg-rose-500/10 text-rose-600",
  gold: "border-accent/40 bg-accent/15 text-[#8a6a10]",
  violet: "border-violet-500/20 bg-violet-500/10 text-violet-700",
};

export const TONE_DOT: Record<Tone, string> = {
  neutral: "bg-primary/30",
  info: "bg-sky-500",
  ok: "bg-emerald-500",
  warn: "bg-amber-500",
  danger: "bg-rose-500",
  gold: "bg-accent",
  violet: "bg-violet-500",
};

export const CARD = "border border-black/[0.07] bg-surface shadow-[0_1px_2px_rgba(26,26,26,0.03)]";
export const CARD_HOVER =
  "transition-[border-color,background-color,box-shadow] hover:border-black/[0.16] hover:shadow-[0_8px_20px_-14px_rgba(26,26,26,0.45)]";

export const inputCls =
  "w-full border border-black/[0.08] bg-surface-muted/50 px-3 py-2 text-[11px] text-primary outline-none transition-colors placeholder:text-primary/30 focus:border-primary/40 focus:bg-surface";

export const selectCls =
  "border border-black/[0.08] bg-surface-muted/50 px-2.5 py-1.5 text-[10.5px] font-medium text-primary outline-none transition-colors focus:border-primary/40";

export const DENSITY_ROW: Record<"compact" | "comfortable" | "spacious", string> = {
  compact: "py-1.5",
  comfortable: "py-2.5",
  spacious: "py-4",
};

export function fmtNum(n: number | null | undefined): string {
  if (!n) return "0";
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 100_000) return `${Math.round(n / 1000)}k`;
  if (n >= 10_000) return `${(n / 1000).toFixed(1)}k`;
  return n.toLocaleString("en-IN");
}

export function fmtBytes(n: number | null | undefined): string {
  if (!n) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.min(units.length - 1, Math.floor(Math.log(n) / Math.log(1024)));
  return `${(n / 1024 ** i).toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

export function fmtMoney(paise: number | null | undefined): string {
  return `₹${((paise || 0) / 100).toLocaleString("en-IN")}`;
}

export function fmtDateTime(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "—";
  return date.toLocaleString();
}

export function fmtDate(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "—";
  return date.toLocaleDateString();
}

export function relTime(msOrIso: number | string | null | undefined): string {
  if (msOrIso == null) return "—";
  const ms = typeof msOrIso === "number" ? msOrIso : new Date(msOrIso).getTime();
  const diff = Date.now() - ms;
  if (!Number.isFinite(diff)) return "—";
  if (diff < 45_000) return "just now";
  const mins = Math.floor(diff / 60_000);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d ago`;
  const weeks = Math.floor(days / 7);
  if (weeks < 5) return `${weeks}w ago`;
  return new Date(ms).toLocaleDateString();
}

/* ────────────────────────────────────────────────────────────────────────────
   Surfaces
   ──────────────────────────────────────────────────────────────────────────── */

export function Panel({
  title, icon: Icon, hint, action, bodyClassName, tone = "neutral", children,
}: {
  title: string;
  icon?: LucideIcon;
  hint?: ReactNode;
  action?: ReactNode;
  bodyClassName?: string;
  tone?: Tone;
  children: ReactNode;
}) {
  return (
    <section className={CARD}>
      <header className="flex items-center gap-2.5 border-b border-black/[0.06] px-3.5 py-2.5 sm:px-4">
        {Icon && (
          <span className={`flex h-7 w-7 shrink-0 items-center justify-center border ${TONE_CLASS[tone]}`}>
            <Icon size={13} strokeWidth={2.1} />
          </span>
        )}
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-[10px] font-bold uppercase tracking-[0.18em] text-primary">{title}</h3>
          {hint && <p className="mt-0.5 truncate text-[10px] leading-none text-primary-muted">{hint}</p>}
        </div>
        {action}
      </header>
      <div className={bodyClassName ?? "p-3.5 sm:p-4"}>{children}</div>
    </section>
  );
}

export function StatTile({
  label, value, icon: Icon, tone = "neutral", hint, onClick, trend,
}: {
  label: string;
  value: ReactNode;
  icon: LucideIcon;
  tone?: Tone;
  hint?: string;
  onClick?: () => void;
  trend?: ReactNode;
}) {
  const inner = (
    <>
      <div className="flex items-start justify-between gap-2">
        <p className="pt-1.5 text-[9.5px] font-bold uppercase tracking-[0.16em] text-primary-muted">{label}</p>
        <span className={`flex h-8 w-8 shrink-0 items-center justify-center border ${TONE_CLASS[tone]}`}>
          <Icon size={14} strokeWidth={2.1} />
        </span>
      </div>
      <p className="mt-1 text-[26px] font-bold leading-none tracking-[-0.02em] text-primary tabular-nums">{value}</p>
      <div className="mt-2 flex min-h-[13px] items-center gap-1.5">
        {hint && <p className="truncate text-[10px] text-primary-muted">{hint}</p>}
        {trend}
        {onClick && (
          <span className="ml-auto hidden shrink-0 items-center gap-0.5 text-[9px] font-bold uppercase tracking-[0.14em] text-primary/30 transition-colors group-hover:text-primary sm:flex">
            Open <ArrowRight size={11} strokeWidth={2.4} />
          </span>
        )}
      </div>
    </>
  );
  if (onClick) {
    return (
      <button
        onClick={onClick}
        className={`group ${CARD} ${CARD_HOVER} p-3.5 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary sm:p-4`}
      >
        {inner}
      </button>
    );
  }
  return <div className={`group ${CARD} p-3.5 sm:p-4`}>{inner}</div>;
}

export function Chip({
  tone = "neutral", children, dot = false, title,
}: {
  tone?: Tone;
  children: ReactNode;
  dot?: boolean;
  title?: string;
}) {
  return (
    <span title={title} className={`inline-flex items-center gap-1 border px-1.5 py-[3px] text-[9px] font-bold uppercase tracking-[0.08em] ${TONE_CLASS[tone]}`}>
      {dot && <span className={`h-[5px] w-[5px] shrink-0 ${TONE_DOT[tone]}`} />}
      {children}
    </span>
  );
}

export function StatusChip({ status }: { status: string }) {
  const s = (status || "").toLowerCase();
  const tone: Tone =
    s === "open" || s === "pending" || s === "authorized" || s === "created" ? "warn"
    : s === "reviewing" ? "info"
    : s === "resolved" || s === "replied" || s === "captured" || s === "approved" || s === "active" || s === "verified" ? "ok"
    : s === "failed" || s === "rejected" || s === "banned" || s === "dismissed" ? "danger"
    : s === "warned" ? "warn"
    : "neutral";
  return <Chip tone={tone} dot>{status || "unknown"}</Chip>;
}

export function Avatar({
  name, src, size = "md", ring,
}: {
  name?: string | null;
  src?: string | null;
  size?: "xs" | "sm" | "md" | "lg" | "xl";
  ring?: boolean;
}) {
  const cls =
    size === "xs" ? "h-6 w-6 text-[9px]"
    : size === "sm" ? "h-8 w-8 text-[11px]"
    : size === "lg" ? "h-11 w-11 text-sm"
    : size === "xl" ? "h-16 w-16 text-lg"
    : "h-9 w-9 text-xs";
  const edge = ring ? "ring-1 ring-black/[0.06] ring-offset-1 ring-offset-surface" : "border border-black/[0.08]";
  if (src) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={src} alt="" className={`shrink-0 rounded-full bg-surface-muted object-cover ${edge} ${cls}`} />;
  }
  return (
    <span className={`flex shrink-0 items-center justify-center rounded-full bg-primary/[0.06] font-bold text-primary/45 ${edge} ${cls}`}>
      {name?.[0]?.toUpperCase() || "?"}
    </span>
  );
}

/* ────────────────────────────────────────────────────────────────────────────
   Buttons
   ──────────────────────────────────────────────────────────────────────────── */

type BtnVariant = "primary" | "secondary" | "ghost" | "success" | "successSoft" | "dangerSoft" | "danger";

const BTN_VARIANTS: Record<BtnVariant, string> = {
  primary: "bg-primary text-white hover:bg-primary/85",
  secondary: "border border-black/10 bg-surface text-primary hover:border-black/25 hover:bg-black/[0.02]",
  ghost: "text-primary-muted hover:bg-black/[0.04] hover:text-primary",
  success: "bg-emerald-600 text-white hover:bg-emerald-700",
  successSoft: "border border-emerald-500/20 bg-emerald-500/10 text-emerald-700 hover:bg-emerald-500/15",
  dangerSoft: "border border-rose-500/20 bg-rose-500/10 text-rose-600 hover:bg-rose-500/15",
  danger: "bg-rose-600 text-white hover:bg-rose-700",
};

const BTN_SIZES = {
  xs: "gap-1 px-2 py-1 text-[10px]",
  sm: "gap-1.5 px-2.5 py-1.5 text-[11px]",
  md: "gap-1.5 px-3.5 py-2 text-xs",
} as const;

export function Btn({
  children, onClick, disabled, variant = "secondary", size = "sm", icon, confirm, title, className = "", type = "button", full,
}: {
  children?: ReactNode;
  onClick?: (e: React.MouseEvent<HTMLButtonElement>) => void;
  disabled?: boolean;
  variant?: BtnVariant;
  size?: "xs" | "sm" | "md";
  icon?: ReactNode;
  confirm?: boolean;
  title?: string;
  className?: string;
  type?: "button" | "submit";
  full?: boolean;
}) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      title={title}
      className={`inline-flex shrink-0 items-center justify-center font-semibold transition-[background-color,border-color,color,transform,opacity] active:translate-y-[0.5px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-40 disabled:active:translate-y-0 ${
        confirm ? "border border-amber-500/40 bg-amber-500/15 text-amber-700" : BTN_VARIANTS[variant]
      } ${BTN_SIZES[size]} ${full ? "w-full" : ""} ${className}`}
    >
      {icon}
      {children}
    </button>
  );
}

/**
 * Actions that change live data open a two-step confirmation dialog instead of
 * firing on one tap. Step one restates what will happen; step two is the only
 * place the handler runs, so a mis-click costs one Escape rather than a rollback.
 */
export function ConfirmButton({
  onConfirm, children, confirmLabel, variant = "dangerSoft", size = "sm", icon, disabled, title, className,
  confirmTitle, confirmDescription, confirmDetails,
}: {
  onConfirm: () => void;
  children: ReactNode;
  confirmLabel?: string;
  variant?: BtnVariant;
  size?: "xs" | "sm" | "md";
  icon?: ReactNode;
  disabled?: boolean;
  title?: string;
  className?: string;
  confirmTitle?: ReactNode;
  confirmDescription?: ReactNode;
  confirmDetails?: Array<{ label: string; value: ReactNode }>;
}) {
  const confirm = useConfirmAction();
  const label = typeof children === "string" ? children.trim() : "this action";
  const tone = variant === "danger" || variant === "dangerSoft" ? "danger" : variant === "success" || variant === "successSoft" ? "success" : "primary";
  return (
    <Btn
      variant={variant}
      size={size}
      icon={icon}
      disabled={disabled}
      title={title}
      className={className}
      onClick={async () => {
        const ok = await confirm({
          title: confirmTitle ?? label,
          description: confirmDescription,
          details: confirmDetails,
          confirmLabel: confirmLabel ?? `Yes, ${label.toLowerCase()}`,
          tone,
        });
        if (ok) onConfirm();
      }}
    >
      {children}
    </Btn>
  );
}

export function CopyButton({ value, label = "Copy" }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Btn
      size="xs"
      variant="secondary"
      icon={copied ? <Check size={11} /> : <Copy size={11} />}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setCopied(true);
          setTimeout(() => setCopied(false), 1800);
        } catch { /* clipboard unavailable */ }
      }}
    >
      {copied ? "Copied" : label}
    </Btn>
  );
}

/* ────────────────────────────────────────────────────────────────────────────
   Inputs
   ──────────────────────────────────────────────────────────────────────────── */

export function SearchInput({
  value, onChange, placeholder = "Search…", className = "",
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
}) {
  return (
    <div className={`relative min-w-[180px] ${className}`}>
      <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-primary/35" />
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className={`${inputCls} pl-9 pr-8`}
      />
      {value && (
        <button
          type="button"
          onClick={() => onChange("")}
          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-primary/35 transition-colors hover:text-primary"
          aria-label="Clear search"
        >
          <X size={13} />
        </button>
      )}
    </div>
  );
}

export function Segmented<T extends string>({
  value, options, onChange, className = "",
}: {
  value: T;
  options: Array<{ id: T; label: string; count?: number; tone?: Tone }>;
  onChange: (value: T) => void;
  className?: string;
}) {
  return (
    <div className={`flex flex-wrap gap-1.5 ${className}`}>
      {options.map((option) => {
        const active = option.id === value;
        return (
          <button
            key={option.id}
            type="button"
            onClick={() => onChange(option.id)}
            className={`flex shrink-0 items-center gap-1.5 border px-2.5 py-1.5 text-[10.5px] font-semibold transition-colors ${
              active
                ? "border-primary bg-primary text-white"
                : "border-black/[0.08] bg-surface text-primary-muted hover:text-primary"
            }`}
          >
            {option.label}
            {typeof option.count === "number" && (
              <span className={`px-1 text-[9px] font-bold tabular-nums ${active ? "bg-white/20 text-white" : "bg-black/[0.06] text-primary/60"}`}>
                {option.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export function Toggle({
  checked, onChange, label, hint, disabled,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  hint?: string;
  disabled?: boolean;
}) {
  return (
    <label className={`flex items-start gap-3 ${disabled ? "opacity-60" : "cursor-pointer"}`}>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={`relative mt-0.5 h-5 w-9 shrink-0 rounded-full border transition-colors ${checked ? "border-emerald-600 bg-emerald-600" : "border-black/15 bg-black/[0.08]"}`}
      >
        <span className={`absolute top-1/2 h-3.5 w-3.5 -translate-y-1/2 rounded-full bg-white shadow-sm transition-[left] ${checked ? "left-[18px]" : "left-[3px]"}`} />
      </button>
      <span className="min-w-0">
        <span className="block text-[11px] font-semibold text-primary">{label}</span>
        {hint && <span className="mt-0.5 block text-[10px] leading-relaxed text-primary-muted">{hint}</span>}
      </span>
    </label>
  );
}

/* ────────────────────────────────────────────────────────────────────────────
   Feedback
   ──────────────────────────────────────────────────────────────────────────── */

export function Notice({
  tone = "info", title, children, action, className = "",
}: {
  tone?: Tone;
  title?: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  const Icon = tone === "ok" ? CheckCircle2 : tone === "danger" ? AlertCircle : tone === "warn" ? AlertCircle : CheckCircle2;
  return (
    <div className={`flex items-start gap-2.5 border px-3.5 py-2.5 ${TONE_CLASS[tone]} ${className}`}>
      <Icon size={14} className="mt-0.5 shrink-0" />
      <div className="min-w-0 flex-1 text-[11px] leading-relaxed">
        {title && <p className="font-bold">{title}</p>}
        {children}
      </div>
      {action}
    </div>
  );
}

export function EmptyState({
  icon, label, hint, action,
}: {
  icon: ReactNode;
  label: string;
  hint?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 border border-dashed border-black/[0.12] bg-surface px-6 py-14 text-center">
      <span className="flex h-12 w-12 items-center justify-center border border-black/[0.06] bg-surface-muted text-primary/30">{icon}</span>
      <div>
        <p className="text-xs font-semibold text-primary">{label}</p>
        {hint && <p className="mx-auto mt-1 max-w-xs text-[10.5px] leading-relaxed text-primary-muted">{hint}</p>}
      </div>
      {action}
    </div>
  );
}

export function LoadingBlock({ label }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-2 border border-black/[0.06] bg-surface px-4 py-10 text-[11px] text-primary-muted">
      <Loader2 size={14} className="animate-spin" />
      {label || "Loading…"}
    </div>
  );
}

export function SkeletonPage() {
  return (
    <div className="space-y-3 lg:space-y-4">
      <div className="h-[46px] animate-pulse border border-black/[0.06] bg-surface" />
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-6">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="h-[112px] animate-pulse border border-black/[0.06] bg-surface" />
        ))}
      </div>
      <div className="grid gap-3 lg:grid-cols-4 lg:gap-4">
        <div className="h-[168px] animate-pulse border border-black/[0.06] bg-surface lg:col-span-3" />
        <div className="hidden h-[168px] animate-pulse border border-black/[0.06] bg-surface lg:block" />
      </div>
      <div className="h-[260px] animate-pulse border border-black/[0.06] bg-surface" />
    </div>
  );
}

export function SkeletonList({ rows = 4 }: { rows?: number }) {
  return (
    <div className="space-y-2">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="h-[72px] animate-pulse border border-black/[0.06] bg-surface" style={{ animationDelay: `${i * 90}ms` }} />
      ))}
    </div>
  );
}

/* ────────────────────────────────────────────────────────────────────────────
   Data table with configurable columns
   ──────────────────────────────────────────────────────────────────────────── */

export interface Column<T> {
  key: string;
  label: string;
  width?: string;
  align?: "left" | "right" | "center";
  render: (row: T) => ReactNode;
  className?: string;
}

export function DataTable<T>({
  columns, rows, rowKey, onRowClick, empty, density = "comfortable", rowClassName,
}: {
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  onRowClick?: (row: T) => void;
  empty?: ReactNode;
  density?: "compact" | "comfortable" | "spacious";
  rowClassName?: (row: T) => string;
}) {
  if (rows.length === 0) return <>{empty}</>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left">
        <thead>
          <tr className="border-b border-black/[0.06] bg-surface-muted/70 text-[9.5px] font-bold uppercase tracking-[0.14em] text-primary-muted">
            {columns.map((column) => (
              <th
                key={column.key}
                style={column.width ? { width: column.width } : undefined}
                className={`px-3.5 py-2.5 font-bold ${column.align === "right" ? "text-right" : column.align === "center" ? "text-center" : ""}`}
              >
                {column.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr
              key={rowKey(row)}
              onClick={onRowClick ? () => onRowClick(row) : undefined}
              className={`border-b border-black/[0.04] transition-colors last:border-0 ${onRowClick ? "cursor-pointer hover:bg-black/[0.015]" : ""} ${rowClassName?.(row) || ""}`}
            >
              {columns.map((column) => (
                <td
                  key={column.key}
                  className={`px-3.5 ${DENSITY_ROW[density]} ${column.align === "right" ? "text-right" : column.align === "center" ? "text-center" : ""} ${column.className || ""}`}
                >
                  {column.render(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Pagination({
  total, limit, offset, onPage, label,
}: {
  total: number;
  limit: number;
  offset: number;
  onPage: (offset: number) => void;
  label?: string;
}) {
  const page = Math.floor(offset / Math.max(1, limit)) + 1;
  const pages = Math.max(1, Math.ceil(total / Math.max(1, limit)));
  const from = total === 0 ? 0 : offset + 1;
  const to = Math.min(total, offset + limit);
  return (
    <div className="flex flex-wrap items-center gap-2 border border-black/[0.06] bg-surface px-3 py-2">
      <span className="text-[10px] text-primary-muted">
        {label || "Rows"} <strong className="tabular-nums text-primary">{from}–{to}</strong> of{" "}
        <strong className="tabular-nums text-primary">{total}</strong>
      </span>
      <div className="ml-auto flex items-center gap-1.5">
        <Btn size="xs" variant="secondary" icon={<ArrowLeft size={11} />} disabled={offset <= 0} onClick={() => onPage(Math.max(0, offset - limit))}>
          Prev
        </Btn>
        <span className="min-w-[52px] text-center text-[10px] font-semibold tabular-nums text-primary-muted">{page} / {pages}</span>
        <Btn size="xs" variant="secondary" disabled={offset + limit >= total} onClick={() => onPage(offset + limit)}>
          Next <ArrowRight size={11} />
        </Btn>
      </div>
    </div>
  );
}

/* ────────────────────────────────────────────────────────────────────────────
   Drawer & modal
   ──────────────────────────────────────────────────────────────────────────── */

export function Drawer({
  open, onClose, title, subtitle, header, children, footer, width = "max-w-2xl",
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  subtitle?: ReactNode;
  header?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  width?: string;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previous;
    };
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[90] flex justify-end bg-black/45 backdrop-blur-sm" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={`admin-fade flex h-full w-full ${width} flex-col border-l border-black/[0.08] bg-surface shadow-2xl`}>
        <div className="shrink-0 border-b border-black/[0.06] bg-surface/95 px-4 py-3.5 backdrop-blur-xl sm:px-5">
          <div className="flex items-start gap-3">
            <div className="min-w-0 flex-1">
              <p className="font-serif text-[16px] font-bold leading-tight tracking-tight text-primary">{title}</p>
              {subtitle && <div className="mt-0.5 text-[10.5px] text-primary-muted">{subtitle}</div>}
            </div>
            <button
              type="button"
              onClick={onClose}
              className="flex h-8 w-8 shrink-0 items-center justify-center text-primary-muted transition-colors hover:bg-black/[0.04] hover:text-primary"
              aria-label="Close"
            >
              <X size={16} />
            </button>
          </div>
          {header}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5">{children}</div>
        {footer && <div className="shrink-0 border-t border-black/[0.06] bg-surface px-4 py-3 sm:px-5">{footer}</div>}
      </div>
    </div>
  );
}

export function Modal({
  open, onClose, title, children, footer,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[95] flex items-end justify-center bg-black/50 backdrop-blur-sm sm:items-center sm:p-6" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="admin-pop w-full max-w-lg border border-black/[0.08] bg-surface shadow-2xl">
        <div className="flex items-center gap-3 border-b border-black/[0.06] px-4 py-3">
          <p className="min-w-0 flex-1 font-serif text-[15px] font-bold text-primary">{title}</p>
          <button type="button" onClick={onClose} className="text-primary-muted hover:text-primary" aria-label="Close">
            <X size={16} />
          </button>
        </div>
        <div className="max-h-[70vh] overflow-y-auto p-4">{children}</div>
        {footer && <div className="border-t border-black/[0.06] px-4 py-3">{footer}</div>}
      </div>
    </div>
  );
}

/* ────────────────────────────────────────────────────────────────────────────
   Small display helpers
   ──────────────────────────────────────────────────────────────────────────── */

export function Field({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 border-b border-black/[0.04] py-2 last:border-0">
      <span className="shrink-0 text-[9px] font-bold uppercase tracking-[0.14em] text-primary-muted">{label}</span>
      <span className="min-w-0 break-words text-right text-[11px] font-medium text-primary">{value || "—"}</span>
    </div>
  );
}

export function MiniBars({
  values, tone = "info", height = 56, labels, titles,
}: {
  values: number[];
  tone?: Tone;
  height?: number;
  labels?: string[];
  titles?: string[];
}) {
  const max = Math.max(1, ...values);
  const bar =
    tone === "danger" ? "bg-rose-500/75" : tone === "ok" ? "bg-emerald-500/75" : tone === "violet" ? "bg-violet-500/75" : "bg-sky-500/75";
  return (
    <div>
      <div className="flex items-end gap-[3px]" style={{ height }}>
        {values.map((value, index) => (
          <div key={index} className="group flex h-full min-w-0 flex-1 items-end" title={titles?.[index]}>
            <div
              className={`w-full ${bar} transition-colors`}
              style={{ height: `${Math.max(value > 0 ? 4 : 1, Math.round((value / max) * 100))}%` }}
            />
          </div>
        ))}
      </div>
      {labels && (
        <div className="mt-1 flex justify-between text-[9px] text-primary-muted">
          <span>{labels[0]}</span>
          <span>{labels[Math.floor(labels.length / 2)]}</span>
          <span>{labels[labels.length - 1]}</span>
        </div>
      )}
    </div>
  );
}

export function Progress({ value, tone = "info" }: { value: number; tone?: Tone }) {
  const pct = Math.max(0, Math.min(100, value));
  const color = pct >= 90 ? "bg-rose-500" : pct >= 60 ? "bg-amber-500" : tone === "violet" ? "bg-violet-500" : "bg-emerald-500";
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-black/[0.06]">
      <div className={`h-full rounded-full ${color}`} style={{ width: `${pct}%` }} />
    </div>
  );
}

export function Chips({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap items-center gap-1.5">{children}</div>;
}

export function Dropdown({ label, children, align = "right" }: { label: ReactNode; children: ReactNode; align?: "left" | "right" }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, [open]);
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="inline-flex items-center gap-1.5 border border-black/10 bg-surface px-2.5 py-1.5 text-[10.5px] font-semibold text-primary transition-colors hover:border-black/25"
      >
        {label}
        <ChevronDown size={12} className={`transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div className={`absolute z-30 mt-1 min-w-[190px] border border-black/[0.08] bg-surface p-1 shadow-xl ${align === "right" ? "right-0" : "left-0"}`}>
          {children}
        </div>
      )}
    </div>
  );
}

export function DropdownItem({ onClick, children, danger }: { onClick: () => void; children: ReactNode; danger?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`block w-full px-2.5 py-1.5 text-left text-[10.5px] font-medium transition-colors ${danger ? "text-rose-600 hover:bg-rose-500/10" : "text-primary hover:bg-black/[0.04]"}`}
    >
      {children}
    </button>
  );
}
