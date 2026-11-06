type LoaderSize = "sm" | "md" | "lg";

/**
 * One flat ring in three sizes. The track stays visible so the shape reads as a
 * ring rather than a dot, and only the top edge moves: no glow, no conic
 * gradient, no pulse rings, no heartbeat. Rotation is the built-in 1s linear
 * spin — constant and unhurried — and prefers-reduced-motion stops it in
 * globals.css, leaving a still ring with the same label.
 */
const DIMS: Record<LoaderSize, { ring: string; label: string }> = {
  sm: { ring: "h-4 w-4 border-[1.5px]", label: "text-[11px]" },
  md: { ring: "h-7 w-7 border-2", label: "text-sm" },
  lg: { ring: "h-11 w-11 border-2", label: "text-base" },
};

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
  const { ring, label: labelCls } = DIMS[size];

  const content = (
    <div className={`flex flex-col items-center gap-3 ${className}`} role="status">
      <span
        className={`animate-spin rounded-full border-primary/15 border-t-primary ${ring}`}
        aria-hidden
      />
      {label ? (
        <p className={`font-medium tracking-wide text-primary-muted ${labelCls}`}>{label}</p>
      ) : null}
    </div>
  );

  if (fullScreen) {
    return <div className="flex min-h-[50vh] w-full items-center justify-center">{content}</div>;
  }
  return content;
}

/**
 * Small inline ring for a button that is mid-action. It borrows the surrounding
 * text colour, so a primary button keeps a primary spinner and a ghost button
 * keeps a muted one.
 */
export function Spinner({ size = 16, className = "" }: { size?: number; className?: string }) {
  return (
    <span
      className={`inline-block animate-spin rounded-full ${className}`}
      style={{
        width: size,
        height: size,
        borderWidth: 2,
        borderStyle: "solid",
        borderColor: "color-mix(in oklab, currentColor 22%, transparent)",
        borderTopColor: "currentColor",
      }}
      aria-hidden
    />
  );
}

/**
 * Flat placeholder for content that has not arrived: one tinted block with the
 * gentle opacity pulse, no moving highlight.
 */
export function Skeleton({ className = "" }: { className?: string }) {
  return <div className={`animate-pulse rounded-lg bg-primary/[0.07] ${className}`} aria-hidden />;
}
