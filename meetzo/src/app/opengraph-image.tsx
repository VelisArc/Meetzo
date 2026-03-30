import { ImageResponse } from "next/og";

import { siteConfig } from "@/lib/site";

export const alt = `${siteConfig.name} preview`;
export const size = {
  width: 1200,
  height: 630,
};
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "56px",
          background:
            "linear-gradient(135deg, #f7f2ea 0%, #ffffff 50%, #f0e6d8 100%)",
          color: "#111827",
          fontFamily: "sans-serif",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "16px",
          }}
        >
          <div
            style={{
              width: "68px",
              height: "68px",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              background: "#0f172a",
              color: "white",
              fontSize: "30px",
              fontWeight: 700,
            }}
          >
            M
          </div>
          <div style={{ display: "flex", flexDirection: "column" }}>
            <div style={{ fontSize: "42px", fontWeight: 700 }}>{siteConfig.name}</div>
            <div
              style={{
                fontSize: "18px",
                letterSpacing: "0.28em",
                textTransform: "uppercase",
                color: "#6b7280",
              }}
            >
              Account-based random chat
            </div>
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: "18px", maxWidth: "860px" }}>
          <div style={{ fontSize: "72px", lineHeight: 1.04, fontWeight: 700 }}>
            Clean text chat, video chat, and identity flows.
          </div>
          <div style={{ fontSize: "28px", lineHeight: 1.4, color: "#475569" }}>
            Start with one account, keep verified and pending lanes separate, and finish identity verification in a
            dedicated photo, clip, and result flow.
          </div>
        </div>

        <div style={{ display: "flex", gap: "14px" }}>
          {["Account access", "Optional identity verification", "Adults only"].map((item) => (
            <div
              key={item}
              style={{
                border: "1px solid rgba(15,23,42,0.1)",
                padding: "14px 18px",
                background: "rgba(255,255,255,0.92)",
                fontSize: "20px",
                color: "#334155",
              }}
            >
              {item}
            </div>
          ))}
        </div>
      </div>
    ),
    size,
  );
}
