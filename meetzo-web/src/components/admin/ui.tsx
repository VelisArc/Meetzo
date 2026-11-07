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
   Tokens — one radius scale, one border weight, one readable type scale.
   ──────────────────────────────────────────────────────────────────────────── */

export const TONE_CLASS: Record<Tone, string> = {
  neutral: "border-slate-200 bg-slate-50 text-slate-600",
  info: "border-sky-200 bg-sky-50 text-sky-700",
  ok: "border-emerald-200 bg-emerald-50 text-emerald-700",
  warn: "border-amber-200 bg-amber-50 text-amber-700",
  danger: "border-rose-200 bg-rose-50 text-rose-700",
  gold: "border-amber-300/70 bg-amber-50 text-amber-800",
  violet: "border-violet-200 bg-violet-50 text-violet-700",
};

export const TONE_DOT: Record<Tone, string> = {
  neutral: "bg-slate-400",
  info: "bg-sky-500",
  ok: "bg-emerald-500",
  warn: "bg-amber-500",
  danger: "bg-rose-500",
  gold: "bg-amber-500",
  violet: "bg-violet-500",
};

const TONE_ICON: Record<Tone, string> = {
  neutral: "text-slate-500",
  info: "text-sky-600",
  ok: "text-emerald-600",
  warn: "text-amber-600",
  danger: "text-rose-600",
  gold: "text-amber-600",
  violet: "text-violet-600",
};

export const CARD = "rounded-2xl border border-[#e3e9df] bg-[#fffefa] shadow-[0_8px_24px_-22px_rgba(25,49,38,0.42)]";
export const CARD_HOVER =
  "transition-[border-color,box-shadow,transform] hover:-translate-y-0.5 hover:border-[#bdcbb4] hover:shadow-[0_18px_34px_-24px_rgba(25,49,38,0.5)]";

export const inputCls =
  "h-10 w-full rounded-xl border border-[#dfe6dc] bg-[#fffefa] px-3.5 text-[13px] text-[#19271f] outline-none transition-[border-color,box-shadow] placeholder:text-[#9aa69a] hover:border-[#bdcbb4] focus:border-[#668c65] focus:ring-4 focus:ring-[#739b6b]/10";

export const textareaCls =
  "w-full rounded-xl border border-[#dfe6dc] bg-[#fffefa] px-3.5 py-3 text-[13px] leading-relaxed text-[#19271f] outline-none transition-[border-color,box-shadow] placeholder:text-[#9aa69a] hover:border-[#bdcbb4] focus:border-[#668c65] focus:ring-4 focus:ring-[#739b6b]/10";

export const selectCls =
  "admin-select h-10 rounded-xl border border-[#dfe6dc] bg-[#fffefa] pl-3.5 text-[13px] font-medium text-[#19271f] outline-none transition-[border-color,box-shadow] hover:border-[#bdcbb4] focus:border-[#668c65] focus:ring-4 focus:ring-[#739b6b]/10";

export const DENSITY_ROW: Record<"compact" | "comfortable" | "spacious", string> = {
  compact: "py-2",
  comfortable: "py-3",
  spacious: "py-4",
};

/** The console's micro-label: every section heading uses this one class. */
export const LABEL = "text-[10px] font-bold uppercase tracking-[0.14em] text-[#78877b]";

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
    <section className={`${CARD} overflow-hidden`}>
      <header className="flex items-center gap-3 border-b border-[#edf0e9] px-5 py-4">
        {Icon && (
          <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#eef3e7] ${TONE_ICON[tone]}`}>
            <Icon size={16} strokeWidth={1.9} />
          </span>
        )}
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-[14px] font-bold leading-tight tracking-[-0.02em] text-[#1b2b21]">{title}</h3>
          {hint && <p className="mt-1 truncate text-[11px] leading-tight text-[#78877b]">{hint}</p>}
        </div>
        {action}
      </header>
      <div className={bodyClassName ?? "p-5"}>{children}</div>
    </section>
  );
}

/**
 * The page's own header, rendered by the console shell so every screen —
 * including ones added later — opens with the same three things: where you are,
 * what the screen is for, and the controls that act on it.
 */
export function PageHeader({
  breadcrumb, title, description, actions, meta, tabs,
}: {
  breadcrumb?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  meta?: ReactNode;
  tabs?: ReactNode;
}) {
  return (
    <header className="shrink-0 border-b border-[#e5eae1] bg-[#fffefa]">
      <div className="mx-auto w-full max-w-[1600px] px-4 pb-5 pt-4 sm:px-6 lg:px-8">
        {breadcrumb && <nav aria-label="Breadcrumb" className="mb-2">{breadcrumb}</nav>}
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-[25px] font-bold leading-tight tracking-[-0.04em] text-[#18271e]">{title}</h1>
              {meta}
            </div>
            {description && (
              <p className="mt-1.5 max-w-2xl text-[13px] leading-relaxed text-[#748277]">{description}</p>
            )}
          </div>
          {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
        </div>
        {tabs && <div className="mt-3">{tabs}</div>}
      </div>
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
    <div role="tablist" className="-mb-px flex gap-1 overflow-x-auto border-b border-slate-200/70 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      {items.map((item) => {
        const active = item.id === value;
        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(item.id)}
            className={`relative flex h-9 shrink-0 items-center gap-1.5 px-3.5 text-[13px] font-medium transition-colors ${
              active ? "font-semibold text-slate-900" : "text-slate-500 hover:text-slate-900"
            }`}
          >
            {item.label}
            {typeof item.count === "number" && (
              <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums ${active ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-500"}`}>
                {item.count}
              </span>
            )}
            {active && <span aria-hidden className="absolute inset-x-1.5 bottom-0 h-[2px] rounded-full bg-slate-900" />}
          </button>
        );
      })}
    </div>
  );
}

/** Filter strip that sits directly above a table inside a panel. */
export function Toolbar({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`flex flex-wrap items-center gap-2 border-b border-[#edf0e9] bg-[#fbfcf8] px-5 py-3.5 ${className}`}>{children}</div>;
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
      <div className="flex items-start justify-between gap-3">
        <p className={LABEL}>{label}</p>
        <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#eef3e7] ring-1 ring-[#e1e9da] ${TONE_ICON[tone]}`}>
          <Icon size={17} strokeWidth={1.9} />
        </span>
      </div>
      <p className="mt-4 text-[30px] font-bold leading-none tracking-[-0.045em] text-[#19291f] tabular-nums">{value}</p>
      <div className="mt-3 flex min-h-[18px] items-center gap-1.5">
        {hint && <p className="truncate text-[12px] text-[#78877b]">{hint}</p>}
        {trend}
        {onClick && (
          <span className="ml-auto hidden shrink-0 items-center gap-0.5 text-[11px] font-semibold text-slate-400 transition-colors group-hover:text-slate-900 sm:flex">
            Open <ArrowRight size={11} />
          </span>
        )}
      </div>
    </>
  );
  if (onClick) {
    return (
      <button
        onClick={onClick}
        className={`group ${CARD} ${CARD_HOVER} w-full p-4 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900`}
      >
        {inner}
      </button>
    );
  }
  return <div className={`group ${CARD} p-4`}>{inner}</div>;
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
    <span title={title} className={`inline-flex items-center gap-1 rounded-full border px-2 py-[3px] text-[11px] font-medium tracking-[0.01em] ${TONE_CLASS[tone]}`}>
      {dot && <span className={`h-[5px] w-[5px] shrink-0 rounded-full ${TONE_DOT[tone]}`} />}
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
  const cls =
    size === "xs" ? "h-6 w-6 text-[9px]"
    : size === "sm" ? "h-8 w-8 text-[11px]"
    : size === "lg" ? "h-11 w-11 text-sm"
    : size === "xl" ? "h-16 w-16 text-lg"
    : "h-9 w-9 text-xs";
  const edge = ring ? "ring-1 ring-slate-200 ring-offset-1 ring-offset-white" : "border border-slate-200";
  if (src) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={src} alt="" className={`shrink-0 rounded-full bg-slate-100 object-cover ${edge} ${cls}`} />;
  }
  return (
    <span className={`flex shrink-0 items-center justify-center rounded-full bg-slate-100 font-semibold text-slate-500 ${edge} ${cls}`}>
      {name?.[0]?.toUpperCase() || "?"}
    </span>
  );
}

/* ────────────────────────────────────────────────────────────────────────────
   Buttons
   ──────────────────────────────────────────────────────────────────────────── */

type BtnVariant = "primary" | "secondary" | "ghost" | "success" | "successSoft" | "dangerSoft" | "danger";

const BTN_VARIANTS: Record<BtnVariant, string> = {
  primary: "bg-[#c8e873] text-[#20351f] shadow-[0_5px_14px_rgba(115,150,65,0.18)] hover:bg-[#b9dc5d]",
  secondary: "border border-[#dce5d8] bg-[#fffefa] text-[#304538] shadow-[0_1px_2px_rgba(25,49,38,0.04)] hover:border-[#bacab4] hover:bg-[#f4f7ef] hover:text-[#18271e]",
  ghost: "text-[#68786c] hover:bg-[#eff3ea] hover:text-[#20351f]",
  success: "bg-emerald-600 text-white shadow-sm hover:bg-emerald-700",
  successSoft: "border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100",
  dangerSoft: "border border-rose-200 bg-rose-50 text-rose-600 hover:bg-rose-100",
  danger: "bg-rose-600 text-white shadow-sm hover:bg-rose-700",
};

const BTN_SIZES = {
  xs: "h-7 gap-1 px-2.5 text-[12px]",
  sm: "h-8 gap-1.5 px-3 text-[13px]",
  md: "h-9 gap-2 px-4 text-[13px]",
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
      className={`inline-flex shrink-0 items-center justify-center rounded-lg font-semibold transition-[background-color,border-color,color,transform,opacity,box-shadow] active:translate-y-[0.5px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 disabled:cursor-not-allowed disabled:opacity-40 disabled:active:translate-y-0 ${
        confirm ? "border border-amber-300 bg-amber-50 text-amber-700" : BTN_VARIANTS[variant]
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
      <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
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
          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 transition-colors hover:text-slate-700"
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
    <div className={`inline-flex max-w-full flex-nowrap gap-1 overflow-x-auto rounded-lg border border-slate-200/70 bg-slate-100/70 p-1 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${className}`}>
      {options.map((option) => {
        const active = option.id === value;
        return (
          <button
            key={option.id}
            type="button"
            onClick={() => onChange(option.id)}
            aria-pressed={active}
            className={`flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-3 text-[13px] font-medium transition-colors ${
              active ? "bg-white font-semibold text-slate-900 shadow-sm ring-1 ring-slate-200/80" : "text-slate-500 hover:text-slate-900"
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
    <div className={`flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 ${className}`}>
      <span className="inline-flex items-center gap-2 text-[13px] font-semibold text-slate-900">
        <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-slate-900 px-1.5 text-[11px] font-semibold tabular-nums text-white">{count}</span>
        selected
      </span>
      <span aria-hidden className="h-4 w-px bg-slate-200" />
      {children}
      <Btn size="xs" variant="ghost" className="ml-auto" onClick={onClear}>Clear</Btn>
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
        className={`relative mt-0.5 h-6 w-11 shrink-0 rounded-full transition-colors ${checked ? "bg-slate-900" : "bg-slate-200"}`}
      >
        <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow-sm transition-[left] ${checked ? "left-[22px]" : "left-0.5"}`} />
      </button>
      <span className="min-w-0">
        <span className="block text-[13px] font-medium text-slate-900">{label}</span>
        {hint && <span className="mt-0.5 block text-[12px] leading-relaxed text-slate-500">{hint}</span>}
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
    <div className={`flex items-start gap-2.5 rounded-lg border px-4 py-3 ${TONE_CLASS[tone]} ${className}`}>
      <Icon size={15} className="mt-0.5 shrink-0" />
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
    <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-slate-300 bg-white px-6 py-14 text-center">
      <span className="flex h-12 w-12 items-center justify-center rounded-full bg-slate-50 text-slate-400 ring-1 ring-slate-200/70">{icon}</span>
      <div>
        <p className="text-[13px] font-semibold text-slate-900">{label}</p>
        {hint && <p className="mx-auto mt-1 max-w-xs text-[12px] leading-relaxed text-slate-500">{hint}</p>}
      </div>
      {action}
    </div>
  );
}

export function LoadingBlock({ label }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-2 rounded-xl border border-slate-200/70 bg-white px-4 py-10 text-[12px] text-slate-500 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
      <Loader2 size={14} className="animate-spin" />
      {label || "Loading…"}
    </div>
  );
}

export function SkeletonPage() {
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="h-[116px] animate-pulse rounded-xl bg-slate-200/60" />
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-4">
        <div className="h-[180px] animate-pulse rounded-xl bg-slate-200/60 lg:col-span-3" />
        <div className="hidden h-[180px] animate-pulse rounded-xl bg-slate-200/60 lg:block" />
      </div>
      <div className="h-[260px] animate-pulse rounded-xl bg-slate-200/60" />
    </div>
  );
}

export function SkeletonList({ rows = 4 }: { rows?: number }) {
  return (
    <div className="space-y-2">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="h-[68px] animate-pulse rounded-lg bg-slate-200/60" style={{ animationDelay: `${i * 90}ms` }} />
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
      <table className="w-full min-w-[640px] text-left text-[13px]">
        <thead>
          <tr className="border-b border-[#e5eadf] bg-[#f5f7f1]">
            {columns.map((column) => (
              <th
                key={column.key}
                scope="col"
                style={column.width ? { width: column.width } : undefined}
                className={`whitespace-nowrap px-4 py-3 text-[10px] font-bold uppercase tracking-[0.13em] text-[#778579] ${column.align === "right" ? "text-right" : column.align === "center" ? "text-center" : ""}`}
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
              className={`border-b border-[#edf0e9] align-middle transition-colors last:border-0 ${onRowClick ? "cursor-pointer hover:bg-[#f7f9f4]" : ""} ${rowClassName?.(row) || ""}`}
            >
              {columns.map((column) => (
                <td
                  key={column.key}
                  className={`px-4 ${DENSITY_ROW[density]} ${column.align === "right" ? "text-right" : column.align === "center" ? "text-center" : ""} ${column.className || ""}`}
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
      <div className="ml-auto flex items-center gap-1.5">
        <Btn size="xs" variant="secondary" icon={<ArrowLeft size={11} />} disabled={offset <= 0} onClick={() => onPage(Math.max(0, offset - limit))}>
          Prev
        </Btn>
        <span className="min-w-[52px] text-center text-[11px] font-medium tabular-nums text-primary-muted">{page} / {pages}</span>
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
    <div className="fixed inset-0 z-[90] flex justify-end bg-slate-900/40 backdrop-blur-[2px]" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={`admin-fade flex h-full w-full ${width} flex-col border-l border-slate-200 bg-white shadow-2xl sm:rounded-l-2xl`}>
        <div className="shrink-0 border-b border-slate-100 px-5 py-4">
          <div className="flex items-start gap-3">
            <div className="min-w-0 flex-1">
              <p className="text-[16px] font-semibold leading-tight tracking-[-0.01em] text-slate-900">{title}</p>
              {subtitle && <div className="mt-1 text-[12px] text-slate-500">{subtitle}</div>}
            </div>
            <button
              type="button"
              onClick={onClose}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
              aria-label="Close"
            >
              <X size={16} />
            </button>
          </div>
          {header}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5">{children}</div>
        {footer && <div className="shrink-0 border-t border-slate-100 bg-slate-50/60 px-5 py-3.5">{footer}</div>}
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
    <div className="fixed inset-0 z-[95] flex items-end justify-center bg-slate-900/45 backdrop-blur-[2px] sm:items-center sm:p-6" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="admin-pop w-full max-w-lg rounded-t-2xl border border-slate-200 bg-white shadow-2xl sm:rounded-2xl">
        <div className="flex items-center gap-3 border-b border-slate-100 px-5 py-4">
          <p className="min-w-0 flex-1 text-[16px] font-semibold text-slate-900">{title}</p>
          <button type="button" onClick={onClose} className="text-slate-400 transition-colors hover:text-slate-700" aria-label="Close">
            <X size={16} />
          </button>
        </div>
        <div className="max-h-[70vh] overflow-y-auto p-5">{children}</div>
        {footer && <div className="border-t border-slate-100 bg-slate-50/60 px-5 py-3.5">{footer}</div>}
      </div>
    </div>
  );
}

/* ────────────────────────────────────────────────────────────────────────────
   Small display helpers
   ──────────────────────────────────────────────────────────────────────────── */

export function Field({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 border-b border-slate-100 py-2.5 last:border-0">
      <span className={`shrink-0 ${LABEL}`}>{label}</span>
      <span className="min-w-0 break-words text-right text-[13px] font-medium text-slate-900">{value || "—"}</span>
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
        <div className="mt-1.5 flex justify-between text-[10px] text-slate-500">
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
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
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
        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[12px] font-medium text-slate-700 shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition-colors hover:border-slate-300 hover:bg-slate-50"
      >
        {label}
        <ChevronDown size={12} className={`text-slate-400 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div className={`absolute z-30 mt-1 min-w-[190px] rounded-lg border border-slate-200 bg-white p-1 shadow-lg shadow-slate-900/[0.06] ${align === "right" ? "right-0" : "left-0"}`}>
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
      className={`block w-full rounded-md px-2.5 py-1.5 text-left text-[12px] font-medium transition-colors ${danger ? "text-rose-600 hover:bg-rose-50" : "text-slate-700 hover:bg-slate-100 hover:text-slate-900"}`}
    >
      {children}
    </button>
  );
}
