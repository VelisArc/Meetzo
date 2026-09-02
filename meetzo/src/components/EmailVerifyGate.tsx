"use client";

import type { ReactNode } from "react";
import { useAuth } from "@/components/AuthProvider";
import { Loading } from "@/components/Loading";
// With inline OTP verification during signup, email verification is performed
// before account creation. The global link verification gate is no longer needed.
export default function EmailVerifyGate({ children }: { children: ReactNode }) {
  const { loading } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-surface">
        <Loading />
      </div>
    );
  }

  return <>{children}</>;
}