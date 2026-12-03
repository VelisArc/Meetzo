"use client";

import { useEffect } from "react";
import { useRouter } from "@/i18n/navigation";
import { Loading } from "@/components/Loading";

/** Legacy route: matches and conversations now share one inbox. */
export default function MatchesRedirect() {
  const router = useRouter();

  useEffect(() => {
    router.replace(`/chat${window.location.search}`);
  }, [router]);

  return (
    <div className="flex flex-1 items-center justify-center">
      <Loading />
    </div>
  );
}
