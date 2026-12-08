"use client";

import dynamic from "next/dynamic";

const EcosystemFeaturesDemo = dynamic(
  () => import("@/components/EcosystemFeaturesDemo").then((mod) => mod.EcosystemFeaturesDemo),
  { ssr: false, loading: () => <div className="p-8 text-center">Loading ecosystem demo...</div> }
);

export default function EcosystemDemoPage() {
  return (
    <div className="min-h-screen bg-gray-50">
      <EcosystemFeaturesDemo />
    </div>
  );
}