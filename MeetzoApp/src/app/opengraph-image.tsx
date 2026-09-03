export const dynamic = "force-static";
import { ImageResponse } from "next/og";

export const alt = "Meetzo — Luxury Dating & Meaningful Connections";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpengraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          background: "radial-gradient(circle at center, #242424 0%, #121212 100%)",
          fontFamily: "sans-serif",
          position: "relative",
        }}
      >
        {/* Subtle decorative border */}
        <div
          style={{
            position: "absolute",
            inset: 32,
            border: "1px solid rgba(228, 197, 128, 0.25)",
            borderRadius: 24,
            display: "flex",
          }}
        />

        {/* Brand Monogram Icon Badge */}
        <div
          style={{
            width: 96,
            height: 96,
            borderRadius: 28,
            background: "linear-gradient(135deg, #F3E0A8 0%, #D4AF37 50%, #AA820A 100%)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            boxShadow: "0 12px 36px rgba(212, 175, 55, 0.35)",
            marginBottom: 28,
          }}
        >
          <span
            style={{
              fontSize: 56,
              fontWeight: 900,
              color: "#121212",
              letterSpacing: -2,
            }}
          >
            M
          </span>
        </div>

        {/* Brand Name */}
        <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
          <span
            style={{
              color: "#F3E0A8",
              fontSize: 76,
              fontWeight: 800,
              letterSpacing: -2,
            }}
          >
            Meetzo
          </span>
        </div>

        {/* Tagline */}
        <div
          style={{
            color: "#FFFFFF",
            fontSize: 28,
            fontWeight: 400,
            marginTop: 16,
            opacity: 0.92,
            letterSpacing: 0.5,
          }}
        >
          Find Your Match & Meaningful Connections
        </div>

        {/* Feature Badges */}
        <div
          style={{
            display: "flex",
            gap: 20,
            marginTop: 40,
          }}
        >
          <div
            style={{
              padding: "10px 24px",
              borderRadius: 999,
              background: "rgba(228, 197, 128, 0.12)",
              border: "1px solid rgba(228, 197, 128, 0.3)",
              color: "#E4C580",
              fontSize: 16,
              fontWeight: 600,
              display: "flex",
            }}
          >
            ✨ Verified Profiles
          </div>
          <div
            style={{
              padding: "10px 24px",
              borderRadius: 999,
              background: "rgba(228, 197, 128, 0.12)",
              border: "1px solid rgba(228, 197, 128, 0.3)",
              color: "#E4C580",
              fontSize: 16,
              fontWeight: 600,
              display: "flex",
            }}
          >
            🔒 End-to-End Encrypted
          </div>
          <div
            style={{
              padding: "10px 24px",
              borderRadius: 999,
              background: "rgba(228, 197, 128, 0.12)",
              border: "1px solid rgba(228, 197, 128, 0.3)",
              color: "#E4C580",
              fontSize: 16,
              fontWeight: 600,
              display: "flex",
            }}
          >
            💎 Luxury Experience
          </div>
        </div>
      </div>
    ),
    { ...size }
  );
}