import { Loading as LoadingSpinner } from "@/components/Loading";

/**
 * Global loading state — shown during route transitions.
 * Perfectly centered luxury loader matching the website.
 */
export default function Loading() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-surface">
      <LoadingSpinner />
    </div>
  );
}

