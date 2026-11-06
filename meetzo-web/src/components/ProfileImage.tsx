"use client";

import { useState, useEffect, useRef } from "react";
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
  /** Classes for the initial-letter fallback (defaults to a light surface). */
  fallbackClassName?: string;
  priority?: boolean;
  sizes?: string;
  /** Called once every retry has failed, so the parent can try another photo. */
  onFinalError?: () => void;
}

/** A dropped request on a phone network is common; the old component treated
 *  the first failure as "this photo is gone" and never tried again. */
const MAX_RETRIES = 2;

function retryUrl(src: string, attempt: number): string {
  if (attempt === 0) return src;
  if (src.startsWith("data:") || src.startsWith("blob:")) return src;
  const separator = src.includes("?") ? "&" : "?";
  return `${src}${separator}_meetzo_retry=${attempt}`;
}

/**
 * Image with a graceful fallback: if the URL stays broken after retries (e.g.
 * the file was deleted from storage), a placeholder with the first letter of
 * the name is rendered instead of a broken image.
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
  fallbackClassName,
  priority = false,
  sizes,
  onFinalError,
}: ProfileImageProps) {
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setFailed(false);
    setAttempt(0);
    if (retryTimer.current) {
      clearTimeout(retryTimer.current);
      retryTimer.current = null;
    }
    return () => {
      if (retryTimer.current) clearTimeout(retryTimer.current);
    };
  }, [src]);

  if (!src || failed) {
    return (
      <div
        className={
          fallbackClassName ??
          `flex items-center justify-center bg-primary/5 font-bold text-primary/40 ${className}`
        }
      >
        <span className="select-none">{fallbackText?.[0]?.toUpperCase() || "?"}</span>
      </div>
    );
  }

  const displaySrc = retryUrl(src, attempt);

  const handleError = () => {
    if (attempt < MAX_RETRIES) {
      if (retryTimer.current) clearTimeout(retryTimer.current);
      retryTimer.current = setTimeout(
        () => setAttempt((current) => current + 1),
        400 * (attempt + 1)
      );
      return;
    }
    setFailed(true);
    onFinalError?.();
  };

  return fill ? (
    <Image
      key={displaySrc}
      src={displaySrc}
      alt={alt}
      fill
      priority={priority}
      sizes={sizes}
      className={className}
      unoptimized={unoptimized}
      onError={handleError}
    />
  ) : (
    <Image
      key={displaySrc}
      src={displaySrc}
      alt={alt}
      width={width || 100}
      height={height || 100}
      priority={priority}
      className={className}
      unoptimized={unoptimized}
      onError={handleError}
    />
  );
}
