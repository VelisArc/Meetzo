import { Heart } from "lucide-react";

type LoaderSize = "sm" | "md" | "lg";

const DIMS: Record<LoaderSize, { box: string; core: string; heart: number; label: string }> = {
  sm: { box: "h-8 w-8", core: "h-[68%] w-[68%]", heart: 12, label: "text-[11px]" },
  md: { box: "h-14 w-14", core: "h-[64%] w-[64%]", heart: 20, label: "text-sm" },
  lg: { box: "h-20 w-20", core: "h-[62%] w-[62%]", heart: 30, label: "text-base" },
};

/**
 * Meetzo luxury loader: sweeping gold arc + expanding pulse rings + beating heart.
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
  const { box, core, heart, label: labelCls } = DIMS[size];

  const visual = (
    <div className={`relative flex items-center justify-center ${box}`}>
      {/* expanding gold pulse rings */}
      <span className="absolute inset-0 rounded-[50%] border border-accent/50 animate-ring-pulse" />
      <span
        className="absolute inset-0 rounded-[50%] border border-accent/50 animate-ring-pulse"
        style={{ animationDelay: "1s" }}
      />
      {/* sweeping gold arc */}
      <span
        className="absolute inset-0 rounded-[50%] animate-spin-slow"
        style={{
          background:
            "conic-gradient(from 0deg, transparent 0deg, transparent 200deg, var(--color-accent) 250deg, transparent 300deg, transparent 360deg)",
          filter: "drop-shadow(0 0 6px var(--color-accent))",
        }}
      />
      {/* beating heart core */}
      <span className={`relative flex items-center justify-center rounded-[50%] bg-surface shadow-lg ${core}`}>
        <Heart size={heart} className="text-accent fill-accent animate-heartbeat" />
      </span>
    </div>
  );

  const content = (
    <div className={`flex flex-col items-center gap-3 ${className}`}>
      {visual}
      {label ? <p className={`font-medium tracking-wide text-primary-muted ${labelCls}`}>{label}</p> : null}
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
      className={`inline-block rounded-[50%] animate-spin-slow ${className}`}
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
