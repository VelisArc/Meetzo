"use client";

import { useState, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useAuth } from "@/components/AuthProvider";

function QuerySession({ children }: { children: ReactNode }) {
  const [client] = useState(() => new QueryClient());
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

export default function SessionQueryProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  // Switching accounts starts a fresh cache for account-scoped queries.
  return <QuerySession key={user?.uid}>{children}</QuerySession>;
}
