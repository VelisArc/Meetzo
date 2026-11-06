import { Loading as LoadingSpinner } from "@/components/Loading";

/**
 * Global loading state — shown during route transitions.
 * Uses the existing branded Loading component.
 */
export default function Loading() {
  return <LoadingSpinner />;
}
