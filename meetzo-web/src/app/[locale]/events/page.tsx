"use client";

import dynamic from "next/dynamic";
import { useTranslations } from "next-intl";
import { useAuth } from "@/components/AuthProvider";
import { useRouter } from "@/i18n/navigation";

function VirtualEventsLoading() {
  const t = useTranslations("virtualEvents");
  return (
    <div className="flex h-[calc(100vh-8rem)] items-center justify-center">
      <div className="text-center">
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-primary/10">
          <svg className="w-7 h-7 text-primary animate-spin" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" fill="none" strokeDasharray="30 60" strokeLinecap="round"><animateTransform attributeName="transform" type="rotate" from="0 12 12" to="360 12 12" dur="1s" repeatCount="indefinite"/></circle></svg>
        </div>
        <p className="text-gray-500">{t("loadingEvents")}</p>
      </div>
    </div>
  );
}

const VirtualEvents = dynamic(() => import("@/components/VirtualEvents"), {
  ssr: false,
  loading: () => <VirtualEventsLoading />,
});

export default function EventsPage() {
  const t = useTranslations("virtualEvents");
  const { user, loading: authLoading } = useAuth();
  const _router = useRouter();

  if (authLoading) {
    return (
      <div className="flex h-[calc(100vh-8rem)] items-center justify-center">
        <div className="text-center">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-primary/10">
            <svg className="w-7 h-7 text-primary animate-spin" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" fill="none" strokeDasharray="30 60" strokeLinecap="round"><animateTransform attributeName="transform" type="rotate" from="0 12 12" to="360 12 12" dur="1s" repeatCount="indefinite"/></circle></svg>
          </div>
          <p className="text-gray-500">{t("loading")}</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return null;
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <VirtualEvents />
    </div>
  );
}