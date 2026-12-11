"use client";

import dynamic from "next/dynamic";
import { useTranslations } from "next-intl";

function EcosystemDemoLoading() {
  const t = useTranslations("ecosystemDemo");
  return <div className="p-8 text-center">{t("loading")}</div>;
}

const EcosystemFeaturesDemo = dynamic(
  () => import("@/components/EcosystemFeaturesDemo").then((mod) => mod.EcosystemFeaturesDemo),
  { ssr: false, loading: () => <EcosystemDemoLoading /> }
);

export default function EcosystemDemoPage() {
  return (
    <div className="min-h-screen bg-gray-50">
      <EcosystemFeaturesDemo />
    </div>
  );
}
