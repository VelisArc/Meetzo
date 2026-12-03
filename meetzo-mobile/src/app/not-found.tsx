"use client";

import { useEffect } from "react";
import Link from "next/link";

const KNOWN_ROUTES = [
  "auth",
  "chat",
  "moments",
  "matches",
  "profile",
  "premium",
  "referral",
  "activity",
  "admin",
  "safety",
  "terms",
  "privacy",
  "cookies",
  "guidelines",
  "child-safety",
  "appeal",
  "refund",
  "support",
  "data-deletion",
];

export default function NotFound() {
  useEffect(() => {
    if (typeof window === "undefined") return;
    const path = window.location.pathname.replace(/^\/+/, "");
    const firstSegment = path.split("/")[0];

    // If the path starts with a known route missing locale prefix, redirect to /en/<path>
    if (KNOWN_ROUTES.includes(firstSegment)) {
      window.location.replace(`/en/${path}${window.location.search}${window.location.hash}`);
    }
  }, []);

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        minHeight: "100vh",
        fontFamily: "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
        textAlign: "center",
        padding: "20px",
        backgroundColor: "#0b0e14",
        color: "#ffffff",
      }}
    >
      <h1 style={{ fontSize: "56px", fontWeight: "800", margin: "0 0 12px", color: "#ff3366" }}>404</h1>
      <p style={{ fontSize: "18px", color: "#9ca3af", marginBottom: "24px" }}>
        Looking for Meetzo? Redirecting...
      </p>
      <Link
        href="/en"
        prefetch={false}
        style={{
          padding: "12px 28px",
          backgroundColor: "#ff3366",
          color: "#ffffff",
          borderRadius: "12px",
          textDecoration: "none",
          fontWeight: 600,
          boxShadow: "0 4px 14px rgba(255, 51, 102, 0.4)",
        }}
      >
        Go to Meetzo
      </Link>
    </div>
  );
}

