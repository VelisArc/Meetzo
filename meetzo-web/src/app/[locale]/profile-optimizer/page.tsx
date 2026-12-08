"use client";

import { useState, useEffect } from "react";
import { useTranslations } from "next-intl";
import { useRouter } from "@/i18n/navigation";
import { useAuth } from "@/components/AuthProvider";
import { Loading } from "@/components/Loading";
import { AIProfileOptimizer } from "@/components/AIProfileOptimizer";
import { ChevronLeft, Brain } from "lucide-react";

export default function ProfileOptimizerPage() {
  const router = useRouter();
  const t = useTranslations("profileOptimizerPage");
  const { user, loading: authLoading } = useAuth();
  const [loading, setLoading] = useState(true);
  const [error, _setError] = useState<string | null>(null);

  useEffect(() => {
    if (!authLoading && !user) {
      router.push("/auth");
    }
  }, [authLoading, user, router]);

  useEffect(() => {
    if (user) setLoading(false);
  }, [user, authLoading]);

  if (authLoading || loading) {
    return (
      <div className="flex h-screen items-center justify-center bg-gray-50">
        <Loading label={t("loading")} size="lg" />
      </div>
    );
  }

  if (!user) return null;

  if (error) {
    return (
      <div className="min-h-screen bg-gray-50 flex flex-col">
        <header className="bg-white border-b border-gray-100 px-4 py-3">
          <div className="max-w-2xl mx-auto flex items-center gap-3">
            <button onClick={() => router.back()} className="p-2 text-gray-500 hover:text-gray-700">
              <ChevronLeft className="h-5 w-5" />
            </button>
            <div className="p-2 bg-gradient-to-br from-purple-500 to-pink-500 rounded-xl">
              <Brain className="h-5 w-5 text-white" />
            </div>
            <h1 className="text-lg font-bold text-gray-900">{t("title")}</h1>
          </div>
        </header>
        <main className="flex-1 max-w-2xl mx-auto w-full p-4 flex items-center justify-center">
          <div className="text-center">
            <p className="text-rose-500 mb-4">{error}</p>
            <button onClick={() => router.back()} className="px-4 py-2 bg-primary text-white rounded-lg">
              {t("backToProfile")}
            </button>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col">
      <header className="bg-white border-b border-gray-100 px-4 py-3 sticky top-0 z-10">
        <div className="max-w-2xl mx-auto flex items-center gap-3">
          <button onClick={() => router.back()} className="p-2 text-gray-500 hover:text-gray-700">
            <ChevronLeft className="h-5 w-5" />
          </button>
          <div className="p-2 bg-gradient-to-br from-purple-500 to-pink-500 rounded-xl">
            <Brain className="h-5 w-5 text-white" />
          </div>
          <div className="flex-1 min-w-0">
            <h1 className="text-lg font-bold text-gray-900 truncate">{t("title")}</h1>
            <p className="text-xs text-gray-500">{t("subtitle")}</p>
          </div>
        </div>
      </header>
      <main className="flex-1 max-w-2xl mx-auto w-full p-4 pb-20">
        <AIProfileOptimizer />
      </main>
    </div>
  );
}