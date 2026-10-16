type LoaderSize = "sm" | "md" | "lg";

const DIMS: Record<LoaderSize, { box: string; core: string; label: string }> = {
  sm: { box: "h-10 w-10", core: "h-7 w-7", label: "text-[11px]" },
  md: { box: "h-16 w-16", core: "h-11 w-11", label: "text-sm" },
  lg: { box: "h-24 w-24", core: "h-16 w-16", label: "text-base" },
};

/**
 * Meetzo Luxury Brand Loader:
 * Official Meetzo brand animation with sweeping gold arc, expanding pulse rings,
 * and the iconic Meetzo brand logo pulsing at the core.
 * Use <Loading /> for full page/section loaders.
 */
export function Loading({
  label,
  size = "md",
  fullScreen = false,
  className = "",
}: {
  label?: string;
  size?: LoaderSize;
  fullScreen?: boolean;
  className?: string;
}) {
  const { box, core, label: labelCls } = DIMS[size];

  const visual = (
    <div className={`relative flex items-center justify-center ${box}`}>
      {/* expanding gold pulse rings */}
      <span className="absolute inset-0 rounded-full border border-accent/40 animate-ring-pulse" />
      <span
        className="absolute inset-0 rounded-full border border-accent/30 animate-ring-pulse"
        style={{ animationDelay: "0.85s" }}
      />
      {/* sweeping gold arc */}
      <span
        className="absolute inset-0 rounded-full animate-spin-slow"
        style={{
          background:
            "conic-gradient(from 0deg, transparent 0deg, transparent 200deg, var(--color-accent) 250deg, transparent 300deg, transparent 360deg)",
          filter: "drop-shadow(0 0 6px var(--color-accent))",
        }}
      />
      {/* Official Meetzo brand logo core (replaces generic heart) */}
      <span className={`relative z-10 flex items-center justify-center rounded-full bg-white shadow-lg ${core} p-2 overflow-hidden`}>
        <img
          src="/icon.png?v=2"
          alt="Meetzo"
          className="w-full h-full object-contain animate-heartbeat select-none pointer-events-none drop-shadow-xs"
        />
      </span>
    </div>
  );

  const content = (
    <div className={`flex flex-col items-center gap-3 ${className}`}>
      {visual}
      {label ? <p className={`font-semibold tracking-wide text-primary-muted ${labelCls}`}>{label}</p> : null}
    </div>
  );

  if (fullScreen) {
    return <div className="flex min-h-[50vh] w-full items-center justify-center">{content}</div>;
  }
  return content;
}

/**
 * Small inline spinner for buttons / busy actions.
 */
export function Spinner({ size = 16, className = "" }: { size?: number; className?: string }) {
  return (
    <span
      className={`inline-block rounded-full animate-spin-slow ${className}`}
      style={{
        width: size,
        height: size,
        background:
          "conic-gradient(from 0deg, transparent 0deg, transparent 240deg, currentColor 285deg, transparent 330deg, transparent 360deg)",
      }}
      aria-hidden
    />
  );
}

/**
 * Shimmer skeleton used while content is loading.
 */
export function Skeleton({ className = "" }: { className?: string }) {
  return (
    <div
      className={`rounded-[8px] animate-shimmer ${className}`}
      style={{
        background:
          "linear-gradient(90deg, rgba(0,0,0,0.05) 25%, rgba(0,0,0,0.11) 37%, rgba(0,0,0,0.05) 63%)",
        backgroundSize: "400% 100%",
      }}
    />
  );
}