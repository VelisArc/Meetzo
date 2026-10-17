import { Loader2 } from "lucide-react";

type LoaderSize = "sm" | "md" | "lg";

const DIMS: Record<LoaderSize, { box: string; icon: number; label: string }> = {
  sm: { box: "h-8 w-8", icon: 16, label: "text-[11px]" },
  md: { box: "h-12 w-12", icon: 24, label: "text-sm" },
  lg: { box: "h-16 w-16", icon: 32, label: "text-base" },
};

/**
 * Meetzo luxury loader: clean indeterminate indicator with primary gold/rose accent.
 * Replaces dummy heart/radar animations.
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
  const { box, icon, label: labelCls } = DIMS[size];

  const visual = (
    <div className={`relative flex items-center justify-center ${box}`}>
      <Loader2 size={icon} className="text-primary animate-spin" />
    </div>
  );

  const content = (
    <div className={`flex flex-col items-center gap-3 ${className}`}>
      {visual}
      {label ? <p className={`font-medium tracking-wide text-primary-muted ${labelCls}`}>{label}</p> : null}
    </div>
  );

  if (fullScreen) {
    return <div className="flex-1 w-full h-full flex items-center justify-center min-h-[50vh]">{content}</div>;
  }
  return content;
}

/**
 * Meetzo Brand Splash Screen (restored from 48h ago in GitHub):
 * Displays the luxury animated Meetzo wordmark with gold-rose gradient.
 */
export function MeetzoSplashScreen({ label }: { label?: string }) {
  return (
    <div className="flex-1 w-full h-[100dvh] flex flex-col items-center justify-center bg-surface relative z-50">
      <div className="flex flex-col items-center gap-8 -mt-20">
        {/* Animated Meetzo Wordmark */}
        <div className="animate-pulse">
          <span className="font-serif text-5xl font-medium tracking-tight bg-gradient-to-r from-primary to-[#D4AF37] bg-clip-text text-transparent">
            Meetzo
          </span>
        </div>

        {/* Sleek Loading Spinner underneath */}
        <div className="opacity-60 scale-75">
          <Loading size="md" />
        </div>
        {label ? (
          <p className="text-xs font-medium tracking-widest text-primary-muted uppercase mt-2">
            {label}
          </p>
        ) : null}
      </div>
    </div>
  );
}

/**
 * Small inline spinner for buttons / busy actions.
 */
export function Spinner({ size = 16, className = "" }: { size?: number; className?: string }) {
  return (
    <span
      className={`inline-block rounded-full border-2 border-current border-t-transparent animate-spin ${className}`}
      style={{
        width: size,
        height: size,
        animationDuration: "0.7s",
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

