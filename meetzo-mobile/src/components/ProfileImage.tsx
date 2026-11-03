"use client";

import { useState, useEffect } from "react";
import Image from "next/image";

interface ProfileImageProps {
  src?: string | null;
  alt: string;
  width?: number;
  height?: number;
  className?: string;
  fallbackText?: string;
  unoptimized?: boolean;
  fill?: boolean;
}

/**
 * Image with a graceful fallback: if the URL is broken (e.g. the file was
 * deleted from storage), a placeholder with the first letter of the name is
 * rendered instead of a broken image.
 */
export default function ProfileImage({
  src,
  alt,
  width,
  height,
  className = "",
  fallbackText = "?",
  unoptimized = true,
  fill = false,
}: ProfileImageProps) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (!src || failed) {
    return (
      <div className={`flex items-center justify-center bg-primary/5 font-bold text-primary/40 ${className}`}>
        <span className="select-none">{fallbackText?.[0]?.toUpperCase() || "?"}</span>
      </div>
    );
  }

  return fill ? (
    <Image
      src={src}
      alt={alt}
      fill
      className={className}
      unoptimized={unoptimized}
      onError={() => setFailed(true)}
    />
  ) : (
    <Image
      src={src}
      alt={alt}
      width={width || 100}
      height={height || 100}
      className={className}
      unoptimized={unoptimized}
      onError={() => setFailed(true)}
    />
  );
}
