"use client";

import { useAuth } from "@/components/AuthProvider";

/**
 * Client-side session view for components that only need the signed-in user.
 *
 * `@/lib/auth` is the server session library (cookies, JWT signing, Google
 * exchange) and cannot be imported into a client component; this hook exposes
 * the same `{ user }` shape from the client auth context instead.
 */
export function useSession() {
  const { user } = useAuth();
  return { user };
}

export default useSession;
