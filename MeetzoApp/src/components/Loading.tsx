type LoaderSize = "sm" | "md" | "lg";

const DIMS: Record<LoaderSize, { box: string; ring: string; dot: string; label: string }> = {
  sm: { box: "h-8 w-8", ring: "border-2", dot: "h-2 w-2", label: "text-[11px]" },
  md: { box: "h-12 w-12", ring: "border-[2.5px]", dot: "h-3 w-3", label: "text-sm" },
  lg: { box: "h-16 w-16", ring: "border-3", dot: "h-4 w-4", label: "text-base" },
};

/**
 * Native Android Mobile Loader:
 * Replaces the web heart animation with a sleek, clean native indeterminate indicator.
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
  const { box, ring, label: labelCls } = DIMS[size];

  const visual = (
    <div className={`relative flex items-center justify-center ${box}`}>
      {/* Outer ambient glow */}
      <span className="absolute inset-0 rounded-full bg-accent/10 animate-pulse" />
      {/* Native Material Circular Progress Ring */}
      <span
        className={`absolute inset-0 rounded-full ${ring} border-accent/20 border-t-accent animate-spin`}
        style={{ animationDuration: "0.85s" }}
      />
      {/* Inner subtle core */}
      <span className="h-2 w-2 rounded-full bg-accent/60 animate-ping" />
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
 * Native Discovery Radar Finder for the Discover tab:
 * Sleek native concentric radar pulses searching for nearby profiles.
 */
export function DiscoveryRadar({
  avatarUrl,
  label = "Searching nearby...",
}: {
  avatarUrl?: string;
  label?: string;
}) {
  return (
    <div className="flex flex-col items-center justify-center py-12 px-4">
      <div className="relative flex items-center justify-center w-36 h-36">
        {/* Concentric radar waves */}
        <span className="absolute inset-0 rounded-full border border-accent/25 animate-ping opacity-30" style={{ animationDuration: "2.4s" }} />
        <span className="absolute -inset-4 rounded-full border border-accent/20 animate-ping opacity-25" style={{ animationDuration: "2.4s", animationDelay: "0.8s" }} />
        <span className="absolute -inset-8 rounded-full border border-accent/15 animate-ping opacity-20" style={{ animationDuration: "2.4s", animationDelay: "1.6s" }} />

        {/* Center avatar / radar dot */}
        <div className="relative z-10 w-20 h-20 rounded-full bg-gradient-to-tr from-accent to-amber-300 p-0.5 shadow-xl shadow-accent/20">
          <div className="w-full h-full rounded-full bg-surface overflow-hidden flex items-center justify-center">
            {avatarUrl ? (
              <img src={avatarUrl} alt="You" className="w-full h-full object-cover" />
            ) : (
              <div className="w-full h-full bg-accent/10 flex items-center justify-center">
                <span className="w-6 h-6 rounded-full bg-accent animate-pulse" />
              </div>
            )}
          </div>
        </div>
      </div>

      {label ? (
        <p className="mt-6 text-xs font-semibold text-primary-muted tracking-wider uppercase">
          {label}
        </p>
      ) : null}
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
