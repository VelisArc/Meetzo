import { Loading as LoadingSpinner } from "@/components/Loading";

/**
 * Global loading state — shown during route transitions.
 * Acts as a splash screen on initial load.
 */
export default function Loading() {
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
          <LoadingSpinner />
        </div>
      </div>
    </div>
  );
}
