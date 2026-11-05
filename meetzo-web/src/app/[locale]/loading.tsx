import { PageSkeleton } from "@/components/Loading";

/**
 * Global route-transition state. A skeleton of the destination page keeps the
 * layout stable and communicates what is arriving; a centred spinner over an
 * empty screen reads as a slow app.
 */
export default function Loading() {
  return <PageSkeleton />;
}
