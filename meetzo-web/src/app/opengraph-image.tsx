export const dynamic = "force-static";
import { ImageResponse } from "next/og";

export const alt = "Meetzo — Find Your Match";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const HEART_GRADIENT = "linear-gradient(135deg, #FF7A18 0%, #FF2D78 55%, #A855F7 100%)";

function HeartMark() {
  return (
    <div style={{ position: "relative", width: 150, height: 140, display: "flex", marginBottom: 28 }}>
      <div style={{ position: "absolute", left: 0, top: 0, width: 75, height: 75, borderRadius: 40, background: HEART_GRADIENT, display: "flex" }} />
      <div style={{ position: "absolute", left: 75, top: 0, width: 75, height: 75, borderRadius: 40, background: HEART_GRADIENT, display: "flex" }} />
      <div
        style={{
          position: "absolute", left: 22, top: 26, width: 106, height: 106,
          background: HEART_GRADIENT, transform: "rotate(45deg)", display: "flex",
        }}
      />
    </div>
  );
}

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
          background: "linear-gradient(180deg, #FFF9F7 0%, #FDEEF3 100%)",
          fontFamily: "sans-serif",
          position: "relative",
        }}
      >
        {/* Subtle decorative border */}
        <div
          style={{
            position: "absolute",
            inset: 32,
            border: "1px solid rgba(255, 45, 120, 0.2)",
            borderRadius: 24,
            display: "flex",
          }}
        />

        <HeartMark />

        {/* Brand Name */}
        <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
          <span
            style={{
              color: "#1A1A1A",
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
            color: "#6B7280",
            fontSize: 28,
            fontWeight: 400,
            marginTop: 16,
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
              background: "rgba(255, 45, 120, 0.08)",
              border: "1px solid rgba(255, 45, 120, 0.25)",
              color: "#DB2777",
              fontSize: 16,
              fontWeight: 600,
              display: "flex",
            }}
          >
            Verified Profiles
          </div>
          <div
            style={{
              padding: "10px 24px",
              borderRadius: 999,
              background: "rgba(255, 45, 120, 0.08)",
              border: "1px solid rgba(255, 45, 120, 0.25)",
              color: "#DB2777",
              fontSize: 16,
              fontWeight: 600,
              display: "flex",
            }}
          >
            Direct Chat with Matches
          </div>
          <div
            style={{
              padding: "10px 24px",
              borderRadius: 999,
              background: "rgba(255, 45, 120, 0.08)",
              border: "1px solid rgba(255, 45, 120, 0.25)",
              color: "#DB2777",
              fontSize: 16,
              fontWeight: 600,
              display: "flex",
            }}
          >
            Real Connections
          </div>
        </div>
      </div>
    ),
    { ...size }
  );
}
