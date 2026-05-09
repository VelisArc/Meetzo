"use client";

import React, { useMemo } from "react";
import Image from "next/image";
import { UserRound } from "lucide-react";

type ProfileAvatarProps = {
  src?: string | null;
  alt: string;
  className?: string;
  iconClassName?: string;
  seed?: string | null;
};

function buildFallbackPalette(seed: string) {
  let hash = 0;

  for (let index = 0; index < seed.length; index += 1) {
    hash = (hash * 31 + seed.charCodeAt(index)) % 360;
  }

  const hue = Math.abs(hash);
  return {
    background: `hsl(${hue} 82% 95%)`,
    border: `hsl(${hue} 55% 82%)`,
    foreground: `hsl(${hue} 52% 38%)`,
  };
}

function getFallbackText(label: string) {
  const parts = label
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2);

  if (parts.length === 0) {
    return "G";
  }

  return parts.map((part) => part[0]?.toUpperCase() ?? "").join("");
}

export const ProfileAvatar = React.memo(function ProfileAvatar({ src, alt, className = "", iconClassName = "", seed }: ProfileAvatarProps) {
  const fallbackSeed = seed?.trim() || alt || "guest";

  // Memoize the palette and fallback text generation to prevent expensive hash calculation and string manipulation on every render
  const palette = useMemo(() => buildFallbackPalette(fallbackSeed), [fallbackSeed]);
  const fallbackText = useMemo(() => getFallbackText(alt), [alt]);

  const wrapperClassName = useMemo(() => [
    "relative flex shrink-0 items-center justify-center overflow-hidden rounded-full border border-glass-border bg-[#f3efe8] text-muted",
    className,
  ].filter(Boolean).join(" "), [className]);

  const iconClasses = useMemo(() => ["text-[0.42em] font-semibold tracking-[0.08em]", iconClassName].filter(Boolean).join(" "), [iconClassName]);

  return (
    <div
      className={wrapperClassName}
      style={!src ? { backgroundColor: palette.background, borderColor: palette.border, color: palette.foreground } : undefined}
    >
      {src ? (
        <Image src={src} alt={alt} fill unoptimized sizes="160px" className="object-cover" />
      ) : (
        <div className="flex h-full w-full items-center justify-center">
          <span className={iconClasses}>
            {fallbackText}
          </span>
          <UserRound className="sr-only" />
        </div>
      )}
    </div>
  );
});
