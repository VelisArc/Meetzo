"use client";

/* Native builds must render plain <img>: blob:/data: URLs never go through
   the Next image optimizer, and `next/image` cannot serve them locally. */
/* eslint-disable @next/next/no-img-element */

import { useState, useEffect, useRef, useMemo, useCallback } from "react";

interface OptimizedImageProps {
  src: string;
  alt: string;
  className?: string;
  priority?: boolean;
  fill?: boolean;
  sizes?: string;
  placeholder?: "blur" | "empty";
  blurDataURL?: string;
  style?: React.CSSProperties;
  /** Tried in order when `src` cannot be loaded (e.g. a deleted first photo). */
  fallbackSrcs?: Array<string | null | undefined>;
  /** Called when the component moves on to one of the fallback sources. */
  onFallbackSrc?: (src: string) => void;
  /** Called once a source has exhausted its retries, before the next one. */
  onSourceFailed?: (src: string) => void;
  /** Called when every candidate has failed and the placeholder is shown. */
  onFinalError?: () => void;
  /** Letter(s) shown in the loading / failed placeholder. Defaults to `alt`. */
  fallbackText?: string;
}

/** Two retries per URL: a dropped socket on a mobile network usually clears on
 *  the next attempt, and the old component latched the first failure forever. */
const MAX_RETRIES = 2;
/** A request that hangs shows a black card indefinitely; treat it as a failure
 *  and let the retry / fallback chain take over. */
const LOAD_TIMEOUT_MS = 15_000;
const RETRY_DELAY_MS = 500;

function retryUrl(src: string, attempt: number): string {
  if (attempt === 0) return src;
  if (src.startsWith("data:") || src.startsWith("blob:")) return src;
  const sep = src.includes("?") ? "&" : "?";
  return `${src}${sep}_meetzo_retry=${attempt}`;
}

function initialsFrom(text: string): string {
  const clean = (text || "").trim();
  if (!clean) return "•";
  const first = clean.split(/\s+/)[0]?.[0] || clean[0] || "•";
  return first.toUpperCase();
}

export default function OptimizedImage({
  src,
  alt,
  className = "",
  priority = false,
  fill = false,
  sizes: _sizes = "100vw",
  placeholder = "blur",
  blurDataURL,
  style,
  fallbackSrcs = [],
  onFallbackSrc,
  onSourceFailed,
  onFinalError,
  fallbackText,
}: OptimizedImageProps) {
  const sources = useMemo(() => {
    const list = [src, ...fallbackSrcs].filter(
      (value): value is string => typeof value === "string" && value.length > 0
    );
    return Array.from(new Set(list));
    // Join the fallbacks so an inline `.filter()` from a caller does not restart
    // the retry chain on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src, fallbackSrcs.join("\u0000")]);
  const sourceKey = sources.join("\u0000");

  const [status, setStatus] = useState<"loading" | "loaded" | "failed">("loading");
  const [tick, setTick] = useState(0);
  const progress = useRef({ source: 0, attempt: 0 });
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const sourcesRef = useRef(sources);
  const callbacksRef = useRef({ onFallbackSrc, onSourceFailed, onFinalError });

  sourcesRef.current = sources;
  callbacksRef.current = { onFallbackSrc, onSourceFailed, onFinalError };

  const activeSource = sources[progress.current.source] || "";
  const activeSrc = retryUrl(activeSource, progress.current.attempt);

  const clearRetryTimer = useCallback(() => {
    if (retryTimer.current) {
      clearTimeout(retryTimer.current);
      retryTimer.current = null;
    }
  }, []);

  const markLoaded = useCallback(() => {
    clearRetryTimer();
    setStatus("loaded");
  }, [clearRetryTimer]);

  /** Retry the current URL, then walk the fallback list, then give up. */
  const fail = useCallback(() => {
    clearRetryTimer();
    const current = progress.current;
    const order = sourcesRef.current;

    if (current.attempt < MAX_RETRIES) {
      progress.current = { source: current.source, attempt: current.attempt + 1 };
      setStatus("loading");
      retryTimer.current = setTimeout(
        () => setTick((n) => n + 1),
        RETRY_DELAY_MS * (current.attempt + 1)
      );
      return;
    }

    callbacksRef.current.onSourceFailed?.(order[current.source] || "");

    const next = current.source + 1;
    if (next < order.length) {
      progress.current = { source: next, attempt: 0 };
      setStatus("loading");
      callbacksRef.current.onFallbackSrc?.(order[next]);
      setTick((n) => n + 1);
      return;
    }

    progress.current = { source: Math.max(0, order.length - 1), attempt: MAX_RETRIES };
    setStatus("failed");
    callbacksRef.current.onFinalError?.();
  }, [clearRetryTimer]);

  const failRef = useRef(fail);
  failRef.current = fail;

  // A new URL starts a fresh chain.
  useEffect(() => {
    progress.current = { source: 0, attempt: 0 };
    setStatus("loading");
    setTick((n) => n + 1);
    return clearRetryTimer;
  }, [sourceKey, clearRetryTimer]);

  // Watchdog: an image that never fires load OR error must not stay black.
  useEffect(() => {
    if (status !== "loading" || !activeSrc) return;
    const timer = setTimeout(() => failRef.current(), LOAD_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [status, activeSrc, tick]);

  useEffect(() => clearRetryTimer, [clearRetryTimer]);

  // A cached image can finish before React attaches onLoad (especially when the
  // <img> is remounted with a retry URL); inspect `complete` on mount.
  const setImgRef = useCallback(
    (node: HTMLImageElement | null) => {
      imgRef.current = node;
      if (!node) return;
      if (node.complete) {
        if (node.naturalWidth > 0) markLoaded();
        else failRef.current();
      }
    },
    [markLoaded]
  );

  const blurMemo = useMemo(() => blurDataURL || "", [blurDataURL]);

  const containerStyle = useMemo<React.CSSProperties>(
    () => ({
      ...style,
      position: "relative",
      overflow: "hidden",
      ...(fill ? { width: "100%", height: "100%" } : {}),
    }),
    [style, fill]
  );

  const imgStyle = useMemo<React.CSSProperties>(
    () => ({
      transition:
        "opacity 500ms cubic-bezier(0.25, 0.46, 0.45, 0.94), transform 700ms cubic-bezier(0.25, 0.46, 0.45, 0.94)",
      opacity: status === "loaded" ? 1 : 0,
      transform: status === "loaded" ? "scale(1)" : "scale(1.02)",
      position: fill ? "absolute" : "relative",
      inset: fill ? 0 : undefined,
      width: "100%",
      height: fill ? "100%" : "auto",
      objectFit: "cover",
      objectPosition: "center",
    }),
    [fill, status]
  );

  const label = initialsFrom(fallbackText || alt);

  if (!activeSource || status === "failed") {
    return (
      <div className={className} style={containerStyle} aria-label={alt} role="img">
        <div className="absolute inset-0 bg-gradient-to-br from-zinc-800 via-[#232128] to-zinc-900" />
        <div className="absolute inset-0 flex items-center justify-center">
          <span className="text-8xl font-bold text-white/15 select-none" aria-hidden="true">
            {label}
          </span>
        </div>
        <div className="absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-black/30 to-transparent" aria-hidden="true" />
      </div>
    );
  }

  return (
    <div className={className} style={containerStyle}>
      {/* The skeleton stays underneath the photo, so a slow or refused request
          looks like a deliberate loading state rather than a black rectangle. */}
      {status !== "loaded" && (
        <div className="absolute inset-0" aria-hidden="true">
          {placeholder === "blur" && blurMemo ? (
            <div
              className="absolute inset-0 bg-cover bg-center bg-no-repeat filter blur-[20px] transform scale-110"
              style={{ backgroundImage: `url(${blurMemo})` }}
            />
          ) : (
            <div className="absolute inset-0 bg-gradient-to-br from-zinc-800 via-[#232128] to-zinc-900" />
          )}
          <div className="absolute inset-0 flex items-center justify-center">
            <span className="text-8xl font-bold text-white/10 select-none">{label}</span>
          </div>
          <div className="absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-black/30 to-transparent" />
        </div>
      )}
      <img
        key={activeSrc}
        ref={setImgRef}
        src={activeSrc}
        alt={alt}
        style={imgStyle}
        draggable={false}
        loading={priority ? "eager" : "lazy"}
        decoding="async"
        // React 19 accepts the DOM attribute; older typings do not.
        {...({ fetchpriority: priority ? "high" : "auto" } as Record<string, string>)}
        onLoad={markLoaded}
        onError={fail}
      />
    </div>
  );
}
