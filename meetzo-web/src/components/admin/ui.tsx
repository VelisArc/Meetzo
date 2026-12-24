"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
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
import { AdminDialog } from "./AdminDialog";

/* ────────────────────────────────────────────────────────────────────────────
   Tokens — one radius scale, one border weight, one readable type scale.
   ──────────────────────────────────────────────────────────────────────────── */

export const TONE_CLASS: Record<Tone, string> = {
  neutral: "border-slate-300 bg-slate-50 text-slate-700",
  info: "border-sky-200 bg-sky-50 text-sky-700",
  ok: "border-emerald-200 bg-emerald-50 text-emerald-700",
  warn: "border-amber-200 bg-amber-50 text-amber-700",
  danger: "border-rose-200 bg-rose-50 text-rose-700",
  gold: "border-amber-200 bg-amber-50 text-amber-800",
  violet: "border-violet-200 bg-violet-50 text-violet-700",
};

export const TONE_DOT: Record<Tone, string> = {
  neutral: "bg-[#888888]",
  info: "bg-sky-600",
  ok: "bg-emerald-600",
  warn: "bg-amber-600",
  danger: "bg-rose-600",
  gold: "bg-amber-500",
  violet: "bg-violet-600",
};

/* 16px text on touch widths stops iOS Safari zooming on focus; the compact
   desktop sizes return at sm. Heights stay h-10 so layout never shifts. */
export const inputCls =
  "h-11 w-full rounded-lg border border-border bg-surface px-3 text-base text-primary placeholder:text-primary-muted focus:border-accent sm:h-10 sm:text-[14px]";

export const textareaCls =
  "w-full rounded-lg border border-border bg-surface px-3 py-2.5 text-base leading-relaxed text-primary placeholder:text-primary-muted focus:border-accent sm:text-[14px]";

export const selectCls =
  "h-11 max-w-full rounded-lg border border-border bg-surface px-2.5 text-base font-medium text-primary focus:border-accent sm:h-10 sm:text-[13px]";

export const DENSITY_ROW: Record<"compact" | "comfortable" | "spacious", string> = {
  compact: "py-2",
  comfortable: "py-3",
  spacious: "py-4",
};

export const LABEL = "text-[12px] font-semibold text-primary-muted";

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
  title, icon: Icon, hint, action, bodyClassName, className = "", onClick, tone = "neutral", children,
}: {
  title?: string;
  icon?: LucideIcon;
  hint?: ReactNode;
  action?: ReactNode;
  bodyClassName?: string;
  className?: string;
  onClick?: () => void;
  tone?: Tone;
  children: ReactNode;
}) {
  return (
    <section
      className={`admin-panel ${className}`}
      onClick={onClick}
      onKeyDown={onClick ? (event) => {
        if (event.currentTarget === event.target && (event.key === "Enter" || event.key === " ")) {
          event.preventDefault();
          onClick();
        }
      } : undefined}
      role={onClick ? "button" : undefined}
      tabIndex={onClick ? 0 : undefined}
    >
      {(title || Icon || hint || action) && (
        <header className="admin-panel-heading">
          {Icon && (
            <span className={`admin-panel-heading-icon ${tone !== "neutral" ? TONE_CLASS[tone] : "bg-surface-muted text-primary-muted"}`}>
              <Icon size={16} strokeWidth={1.8} aria-hidden="true" />
            </span>
          )}
          <div className="min-w-0 flex-1">
            {title && <h2 className="text-[15px] font-semibold leading-snug tracking-[-0.015em] text-primary">{title}</h2>}
            {hint && <div className="mt-0.5 text-[12px] leading-snug text-primary-muted">{hint}</div>}
          </div>
          {action && <div className="max-w-full">{action}</div>}
        </header>
      )}
      <div className={`admin-panel-body ${bodyClassName ?? "p-4 sm:p-5"}`}>{children}</div>
    </section>
  );
}

/**
 * The page heading and its local actions sit below the console toolbar.
 */
export function PageHeader({
  title, description, actions, meta,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  meta?: ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
      <div className="min-w-0">
        <h1 className="text-[24px] font-bold leading-tight tracking-[-0.035em] text-primary sm:text-[32px]">{title}</h1>
        {description && <p className="mt-1.5 max-w-[68ch] text-[13px] leading-relaxed text-primary-muted sm:text-[14px]">{description}</p>}
      </div>
      {(meta || actions) && (
        <div className="flex min-w-0 flex-wrap items-center gap-2.5 sm:gap-3">
          {meta}
          {actions}
        </div>
      )}
    </header>
  );
}

/** Underlined section switcher — for screens with several views of one object. */
export function Tabs<T extends string>({
  value, items, onChange,
}: {
  value: T;
  items: Array<{ id: T; label: string; count?: number }>;
  onChange: (value: T) => void;
}) {
  return (
    <div role="tablist" className="-mb-px flex gap-1 overflow-x-auto border-b border-border [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      {items.map((item, index) => {
        const active = item.id === value;
        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={active}
            tabIndex={active ? 0 : -1}
            onClick={() => onChange(item.id)}
            onKeyDown={(event) => {
              const rtl = getComputedStyle(event.currentTarget).direction === "rtl";
              let next = index;
              if (event.key === "ArrowRight") next += rtl ? -1 : 1;
              else if (event.key === "ArrowLeft") next += rtl ? 1 : -1;
              else if (event.key === "Home") next = 0;
              else if (event.key === "End") next = items.length - 1;
              else return;
              event.preventDefault();
              next = (next + items.length) % items.length;
              event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]').item(next)?.focus();
              onChange(items[next].id);
            }}
            className={`relative flex h-9 shrink-0 items-center gap-1.5 px-3.5 text-[13px] font-medium transition-colors ${
              active ? "font-semibold text-accent" : "text-primary-muted hover:text-primary"
            }`}
          >
            {item.label}
            {typeof item.count === "number" && (
              <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums ${active ? "bg-[var(--admin-accent-soft)] text-accent" : "bg-surface-muted text-primary-muted"}`}>
                {item.count}
              </span>
            )}
            {active && <span aria-hidden className="absolute inset-x-1.5 bottom-0 h-[2px] rounded-full bg-accent" />}
          </button>
        );
      })}
    </div>
  );
}

/** Filter strip that sits directly above a table inside a panel. */
export function Toolbar({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`flex flex-wrap items-center gap-2 border-b border-border bg-surface px-4 py-3 ${className}`}>{children}</div>;
}

export function StatTile({
  label, title, value, icon: Icon, tone = "neutral", hint, onClick, trend,
}: {
  label?: string;
  title?: string;
  value: ReactNode;
  icon: LucideIcon;
  tone?: Tone;
  hint?: string;
  onClick?: () => void;
  trend?: ReactNode;
}) {
  const inner = (
    <>
      <div className="flex items-start justify-between gap-2.5">
        <div className="min-w-0">
          <p className="text-[12px] font-semibold leading-snug text-primary-muted sm:text-[13px]">{label ?? title}</p>
          <p className="admin-stat-value mt-2 text-[24px] font-semibold leading-none tracking-[-0.035em] text-primary sm:text-[29px]">{value}</p>
        </div>
        <span className={`grid size-8 shrink-0 place-items-center rounded-lg border sm:size-9 ${TONE_CLASS[tone]}`}>
          <Icon size={17} strokeWidth={1.8} aria-hidden="true" />
        </span>
      </div>
      <div className="mt-2.5 flex min-h-[18px] flex-wrap items-center gap-1.5">
        {hint && <p className="min-w-0 flex-1 text-[11px] leading-snug text-primary-muted sm:text-[12px]">{hint}</p>}
        {trend}
        {onClick && (
          <ArrowRight size={14} aria-hidden="true" className="ms-auto hidden shrink-0 text-primary-muted group-hover:text-accent sm:inline rtl:rotate-180" />
        )}
      </div>
    </>
  );
  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className="admin-stat-tile group w-full p-3 transition-colors sm:p-4"
      >
        {inner}
      </button>
    );
  }
  return <div className="admin-stat-tile p-3 sm:p-4">{inner}</div>;
}

export function Chip({
  tone = "neutral", variant, size = "md", label, children, dot = false, title,
}: {
  tone?: Tone;
  variant?: "outline" | "success" | "warning" | "danger" | "error" | "neutral" | "info" | "ok" | "gold";
  size?: "sm" | "md";
  label?: ReactNode;
  children?: ReactNode;
  dot?: boolean;
  title?: string;
}) {
  const resolvedTone: Tone =
    variant === "success" || variant === "ok" ? "ok"
    : variant === "warning" || variant === "gold" ? "warn"
    : variant === "danger" || variant === "error" ? "danger"
    : variant === "info" ? "info"
    : variant === "outline" || variant === "neutral" ? "neutral"
    : tone;
  const content = label ?? children;
  return (
    <span title={title} className={`admin-chip inline-flex whitespace-nowrap items-center gap-1.5 rounded-full border ${size === "sm" ? "px-1.5 py-0.5 text-[10px]" : "px-2 py-0.5 text-[11px]"} font-semibold leading-normal ${TONE_CLASS[resolvedTone]}`}>
      {dot && <span aria-hidden="true" className={`size-1.5 shrink-0 rounded-full ${TONE_DOT[resolvedTone]}`} />}
      {content}
    </span>
  );
}

export function Badge({ icon: Icon }: { icon: LucideIcon }) {
  return (
    <span className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-border bg-surface text-primary-muted">
      <Icon size={14} aria-hidden="true" />
    </span>
  );
}

export function StatusChip({ status }: { status: string }) {
  const s = (status || "").toLowerCase();
  const tone: Tone =
    s === "open" || s === "pending" || s === "authorized" || s === "created" ? "warn"
    : s === "reviewing" || s === "partially_refunded" ? "info"
    : s === "resolved" || s === "replied" || s === "captured" || s === "approved" || s === "active" || s === "verified" ? "ok"
    : s === "failed" || s === "rejected" || s === "banned" || s === "dismissed" ? "danger"
    : s === "warned" || s === "refunded" ? "warn"
    : "neutral";
  return <Chip tone={tone} dot>{(status || "unknown").replace(/_/g, " ")}</Chip>;
}

export function Avatar({
  name, src, size = "md", ring,
}: {
  name?: string | null;
  src?: string | null;
  size?: "xs" | "sm" | "md" | "lg" | "xl";
  ring?: boolean;
}) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const cls =
    size === "xs" ? "h-6 w-6 text-[9px]"
    : size === "sm" ? "h-8 w-8 text-[11px]"
    : size === "lg" ? "h-11 w-11 text-sm"
    : size === "xl" ? "h-16 w-16 text-lg"
    : "h-9 w-9 text-xs";
  const edge = ring ? "ring-1 ring-border ring-offset-1 ring-offset-surface" : "border border-border";
  const fallbackTones = [
    "bg-slate-100 text-slate-700",
    "bg-sky-100 text-sky-900",
    "bg-amber-100 text-amber-900",
    "bg-rose-100 text-rose-900",
    "bg-violet-100 text-violet-900",
  ];
  const fallbackTone = fallbackTones[(name?.charCodeAt(0) ?? 0) % fallbackTones.length];
  if (src && failedSrc !== src) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={src} alt="" onError={() => setFailedSrc(src)} className={`admin-avatar shrink-0 rounded-full bg-slate-100 object-cover ${edge} ${cls}`} />;
  }
  return (
    <span className={`admin-avatar flex shrink-0 items-center justify-center rounded-full font-semibold ${fallbackTone} ${edge} ${cls}`}>
      {name?.[0]?.toUpperCase() || "?"}
    </span>
  );
}

/* ────────────────────────────────────────────────────────────────────────────
   Buttons
   ──────────────────────────────────────────────────────────────────────────── */

type BtnVariant = "primary" | "secondary" | "ghost" | "outline" | "success" | "successSoft" | "dangerSoft" | "danger";

const BTN_VARIANTS: Record<BtnVariant, string> = {
  primary: "border border-accent bg-accent text-white hover:bg-[var(--admin-accent-hover)]",
  secondary: "border border-border bg-surface text-primary hover:border-accent/40 hover:bg-surface-muted",
  ghost: "border border-transparent text-primary-muted hover:bg-surface-muted hover:text-primary",
  outline: "border border-border bg-transparent text-primary hover:border-accent/40 hover:bg-surface-muted",
  success: "border border-emerald-700 bg-emerald-700 text-white hover:bg-emerald-800",
  successSoft: "border border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100",
  dangerSoft: "border border-rose-300 bg-rose-50 text-rose-800 hover:bg-rose-100",
  danger: "border border-rose-700 bg-rose-700 text-white hover:bg-rose-800",
};

const BTN_SIZES = {
  xs: "min-h-8 gap-1 px-2 text-[11px]",
  sm: "min-h-9 gap-1.5 px-2.5 text-[12px]",
  md: "min-h-10 gap-1.5 px-3.5 text-[13px]",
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
      aria-label={children == null ? title : undefined}
      className={`admin-btn inline-flex shrink-0 items-center justify-center rounded-lg py-1 font-semibold leading-tight transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
        confirm ? "border border-amber-200 bg-amber-50 text-amber-900" : BTN_VARIANTS[variant]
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
    <div className={`relative min-w-0 ${className}`}>
      <Search size={15} className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-primary-muted" />
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        className={`${inputCls} ps-9 pe-9`}
      />
      {value && (
        <button
          type="button"
          onClick={() => onChange("")}
          className="absolute end-1.5 top-1/2 grid size-7 -translate-y-1/2 place-items-center rounded-md text-primary-muted hover:bg-surface-muted hover:text-primary"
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
    <div className={`inline-flex max-w-full flex-nowrap gap-0.5 overflow-x-auto rounded-lg border border-border bg-surface-muted p-1 [scrollbar-width:thin] ${className}`}>
      {options.map((option) => {
        const active = option.id === value;
        return (
          <button
            key={option.id}
            type="button"
            onClick={() => onChange(option.id)}
            aria-pressed={active}
            className={`flex min-h-7 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 text-[12px] font-medium transition-colors ${
              active ? "bg-white font-semibold text-accent shadow-sm ring-1 ring-border" : "text-primary-muted hover:text-primary"
            }`}
          >
            {option.label}
            {typeof option.count === "number" && (
              <span className={`rounded-full px-1.5 text-[11px] font-semibold tabular-nums ${active ? "bg-slate-100 text-slate-700" : "bg-slate-200/60 text-slate-500"}`}>
                {option.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/**
 * The strip that appears once rows are selected: a count, the bulk actions and
 * a clear route out. Shared so every queue states selection the same way.
 */
export function SelectionBar({
  count, children, onClear, className = "",
}: {
  count: number;
  children: ReactNode;
  onClear: () => void;
  className?: string;
}) {
  if (count <= 0) return null;
  return (
    <div className={`flex flex-wrap items-center gap-2 rounded-lg border border-border bg-surface-muted px-3 py-2 ${className}`}>
      <span className="inline-flex items-center gap-2 text-[13px] font-semibold text-primary">
        <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-accent px-1.5 text-[11px] font-semibold tabular-nums text-white">{count}</span>
        selected
      </span>
      <span aria-hidden className="h-4 w-px bg-border" />
      {children}
      <Btn size="xs" variant="ghost" className="ms-auto" onClick={onClear}>Clear</Btn>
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
        aria-label={label}
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={`relative mt-0.5 h-6 w-11 shrink-0 rounded-full transition-colors ${checked ? "bg-accent" : "bg-border"}`}
      >
        <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow-sm ${checked ? "end-0.5" : "start-0.5"}`} />
      </button>
      <span className="min-w-0">
        <span className="block text-[13px] font-medium text-primary">{label}</span>
        {hint && <span className="mt-0.5 block text-[12px] leading-relaxed text-primary-muted">{hint}</span>}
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
  const Icon = tone === "ok" ? CheckCircle2 : AlertCircle;
  return (
    <div role={tone === "danger" ? "alert" : undefined} className={`flex flex-wrap items-start gap-2.5 rounded-lg border px-4 py-3 ${TONE_CLASS[tone]} ${className}`}>
      <Icon size={15} aria-hidden="true" className="mt-0.5 shrink-0" />
      <div className="min-w-0 flex-1 text-[13px] leading-relaxed">
        {title && <p className="font-semibold">{title}</p>}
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
    <div className="admin-state-card flex flex-col items-center justify-center gap-3 px-5 py-12 text-center">
      <span className="grid size-11 place-items-center rounded-xl bg-[var(--admin-accent-soft)] text-accent" aria-hidden="true">{icon}</span>
      <div>
        <p className="text-[14px] font-semibold text-primary">{label}</p>
        {hint && <p className="mx-auto mt-1 max-w-sm text-[13px] leading-relaxed text-primary-muted">{hint}</p>}
      </div>
      {action}
    </div>
  );
}

export function LoadingBlock({ label }: { label?: string }) {
  return (
    <div role="status" className="admin-state-card flex items-center justify-center gap-2 px-4 py-10 text-[13px] text-primary-muted">
      <Loader2 size={16} aria-hidden="true" className="animate-spin text-accent" />
      {label || "Loading…"}
    </div>
  );
}

export function SkeletonPage() {
  return (
    <div className="space-y-5" aria-busy="true" aria-label="Loading data">
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="admin-skeleton h-[112px] rounded-xl border border-border" />
        ))}
      </div>
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.8fr)_minmax(0,1fr)]">
        <div className="admin-skeleton h-[290px] rounded-xl border border-border" />
        <div className="admin-skeleton hidden h-[290px] rounded-xl border border-border xl:block" />
      </div>
    </div>
  );
}

export function SkeletonList({ rows = 4 }: { rows?: number }) {
  return (
    <div className="space-y-2">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="admin-skeleton h-[68px] rounded-lg border border-border" style={{ animationDelay: `${i * 90}ms` }} />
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
    <div className="admin-table-scroll w-full max-w-full">
      <table className="admin-table w-full min-w-[640px] text-start text-[13px]">
        <thead>
          <tr>
            {columns.map((column) => (
              <th
                key={column.key}
                scope="col"
                style={column.width ? { width: column.width } : undefined}
                className={`whitespace-nowrap border-b border-border px-3 py-2.5 text-[12px] font-semibold ${column.align === "right" ? "text-end" : column.align === "center" ? "text-center" : "text-start"} ${column.key === "actions" ? "sticky end-0 z-10 bg-surface-muted" : ""}`}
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
              tabIndex={onRowClick ? 0 : undefined}
              data-interactive={onRowClick ? "" : undefined}
              onClick={onRowClick ? (event) => {
                const target = event.target;
                if (target instanceof Element && target.closest("a, button, input, select, textarea, label")) return;
                onRowClick(row);
              } : undefined}
              onKeyDown={onRowClick ? (event) => {
                if (event.target === event.currentTarget && (event.key === "Enter" || event.key === " ")) {
                  event.preventDefault();
                  onRowClick(row);
                }
              } : undefined}
              className={`align-middle ${onRowClick ? "cursor-pointer focus-visible:-outline-offset-2" : ""} ${rowClassName?.(row) || ""}`}
            >
              {columns.map((column) => (
                <td
                  key={column.key}
                  className={`border-b border-border px-3 ${DENSITY_ROW[density]} ${column.align === "right" ? "text-end" : column.align === "center" ? "text-center" : ""} ${column.className || ""}`}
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
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-[12px] text-primary-muted">
        {label || "Rows"} <strong className="tabular-nums text-primary">{from}–{to}</strong> of{" "}
        <strong className="tabular-nums text-primary">{total}</strong>
      </span>
      <div className="ms-auto flex items-center gap-1.5">
        <Btn size="xs" variant="secondary" icon={<ArrowLeft size={12} className="rtl:rotate-180" />} disabled={offset <= 0} onClick={() => onPage(Math.max(0, offset - limit))}>
          Previous
        </Btn>
        <span className="min-w-[52px] text-center text-[11px] font-medium tabular-nums text-primary-muted">{page} / {pages}</span>
        <Btn size="xs" variant="secondary" disabled={offset + limit >= total} onClick={() => onPage(offset + limit)}>
          Next <ArrowRight size={12} className="rtl:rotate-180" />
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
  const titleId = useId();

  return (
    <AdminDialog open={open} onClose={onClose} labelledBy={titleId} className={`admin-drawer-dialog w-full ${width}`}>
      <div className="flex h-full min-h-0 flex-col">
        <div className="shrink-0 border-b border-border px-5 py-4">
          <div className="flex items-start gap-3">
            <div className="min-w-0 flex-1">
              <h2 id={titleId} className="text-[18px] font-semibold leading-tight tracking-[-0.015em] text-primary">{title}</h2>
              {subtitle && <div className="mt-1 text-[12px] text-primary-muted">{subtitle}</div>}
            </div>
            <button
              type="button"
              onClick={onClose}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-primary-muted transition-colors hover:bg-surface-muted hover:text-primary"
              aria-label="Close"
            >
              <X size={16} />
            </button>
          </div>
          {header}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-5">{children}</div>
        {footer && <div className="shrink-0 border-t border-border bg-surface-muted px-5 py-3.5">{footer}</div>}
      </div>
    </AdminDialog>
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
  const titleId = useId();
  return (
    <AdminDialog open={open} onClose={onClose} labelledBy={titleId} className="admin-centred-dialog w-[32rem]">
      <div>
        <div className="flex items-center gap-3 border-b border-border px-5 py-4">
          <h2 id={titleId} className="min-w-0 flex-1 text-[17px] font-semibold text-primary">{title}</h2>
          <button type="button" onClick={onClose} className="grid size-9 shrink-0 place-items-center rounded-md text-primary-muted hover:bg-surface-muted" aria-label="Close">
            <X size={16} />
          </button>
        </div>
        <div className="max-h-[70vh] overflow-y-auto p-5">{children}</div>
        {footer && <div className="border-t border-border bg-surface-muted px-5 py-3.5">{footer}</div>}
      </div>
    </AdminDialog>
  );
}

/* ────────────────────────────────────────────────────────────────────────────
   Small display helpers
   ──────────────────────────────────────────────────────────────────────────── */

export function Field({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 border-b border-border py-2.5 last:border-0">
      <span className={`shrink-0 ${LABEL}`}>{label}</span>
      <span className="min-w-0 break-words text-end text-[13px] font-medium text-primary">{value || "—"}</span>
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
    tone === "danger" ? "bg-rose-500/70" : tone === "ok" ? "bg-emerald-500/70" : tone === "violet" ? "bg-violet-500/70" : "bg-sky-500/70";
  return (
    <div>
      <div className="flex items-end gap-[3px]" style={{ height }}>
        {values.map((value, index) => (
          <div key={index} className="group flex h-full min-w-0 flex-1 items-end" title={titles?.[index]}>
            <div
              className={`w-full rounded-t-sm ${bar} transition-colors`}
              style={{ height: `${Math.max(value > 0 ? 4 : 1, Math.round((value / max) * 100))}%` }}
            />
          </div>
        ))}
      </div>
      {labels && (
        <div className="mt-1.5 flex justify-between text-[10px] text-primary-muted">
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
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-muted">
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
        aria-expanded={open}
        aria-haspopup="menu"
        className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border bg-surface px-3 py-1.5 text-[12px] font-medium text-primary shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition-colors hover:border-accent/40 hover:bg-surface-muted"
      >
        {label}
        <ChevronDown size={12} className={`text-primary-muted transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div role="menu" className={`absolute z-30 mt-1 min-w-[190px] rounded-lg border border-border bg-surface p-1 shadow-lg ${align === "right" ? "end-0" : "start-0"}`}>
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
      role="menuitem"
      onClick={onClick}
      className={`block min-h-9 w-full rounded-md px-2.5 py-1.5 text-start text-[12px] font-medium transition-colors ${danger ? "text-rose-600 hover:bg-rose-50" : "text-primary hover:bg-surface-muted"}`}
    >
      {children}
    </button>
  );
}
