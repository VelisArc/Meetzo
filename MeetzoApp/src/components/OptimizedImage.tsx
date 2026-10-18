"use client";

import { useState, useEffect, useRef, useMemo } from "react";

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
}

export default function OptimizedImage({
  src,
  alt,
  className = "",
  priority = false,
  fill = false,
  sizes = "100vw",
  placeholder = "blur",
  blurDataURL,
  style,
}: OptimizedImageProps) {
  const [isLoaded, setIsLoaded] = useState(false);
  const [hasError, setHasError] = useState(false);
  const [isInView, setIsInView] = useState(priority);
  const imgRef = useRef<HTMLImageElement>(null);

  const blurDataURLMemo = useMemo(() => {
    if (blurDataURL) return blurDataURL;
    return "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAn/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAAAAX/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwCwAB//2Q==";
  }, [blurDataURL]);

  useEffect(() => {
    if (priority || isInView) return;
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            setIsInView(true);
            observer.disconnect();
          }
        });
      },
      { rootMargin: "100px", threshold: 0.01 }
    );
    if (imgRef.current) observer.observe(imgRef.current);
    return () => observer.disconnect();
  }, [priority]);

  if (hasError) {
    return (
      <div
        className={`w-full h-full bg-gradient-to-br from-zinc-800 to-zinc-900 flex items-center justify-center ${className}`}
        style={style}
      >
        <span className="text-8xl font-bold text-white/20" aria-hidden="true">?</span>
      </div>
    );
  }

  if (!isInView && !priority) {
    return (
      <div className={`w-full h-full bg-gradient-to-br from-zinc-800 to-zinc-900 animate-pulse ${className}`} style={style} />
    );
  }

  const containerStyle = useMemo(() => ({
    ...style,
    position: "relative",
    overflow: "hidden",
    ...(fill ? { width: "100%", height: "100%" } : {}),
  }), [style, fill]);

  const imgStyle = useMemo(() => ({
    width: "100%",
    height: "100%",
    objectFit: "cover",
    objectPosition: "center",
    transition: "opacity 700ms cubic-bezier(0.25, 0.46, 0.45, 0.94), transform 700ms cubic-bezier(0.25, 0.46, 0.45, 0.94)",
    opacity: isLoaded ? 1 : 0,
    transform: isLoaded ? "scale(1)" : "scale(1.02)",
    position: fill ? "absolute" : "relative",
    inset: fill ? 0 : undefined,
    width: fill ? "100%" : "100%",
    height: fill ? "100%" : "auto",
    objectFit: "cover",
    objectPosition: "center",
  }), [fill, isLoaded]);

  const placeholderStyle = useMemo(() => ({
    position: "absolute",
    inset: 0,
    backgroundSize: "cover",
    backgroundPosition: "center",
    backgroundRepeat: "no-repeat",
    filter: "blur(20px)",
    transform: isLoaded ? "scale(1)" : "scale(1.1)",
    opacity: isLoaded ? 0 : 1,
    transition: "opacity 700ms cubic-bezier(0.25, 0.46, 0.45, 0.94), transform 700ms cubic-bezier(0.25, 0.46, 0.45, 0.94)",
    zIndex: 0,
    backgroundImage: `url(${blurDataURLMemo})`,
    backgroundSize: "cover",
    backgroundPosition: "center",
  }), [blurDataURLMemo, isLoaded]);

  const containerStyleWithFill = useMemo(() => ({
    ...containerStyle,
    ...(fill ? { position: "relative", width: "100%", height: "100%" } : {}),
  }), [containerStyle, fill]);

  if (hasError) {
    return (
      <div className={className} style={containerStyleWithFill}>
        <div className="w-full h-full bg-gradient-to-br from-zinc-800 to-zinc-900 flex items-center justify-center">
          <span className="text-8xl font-bold text-white/20" aria-hidden="true">?</span>
        </div>
      </div>
    );
  }

  if (!isInView && !priority) {
    return (
      <div className={`bg-gradient-to-br from-zinc-800 to-zinc-900 animate-pulse ${className}`} style={containerStyleWithFill} />
    );
  }

  return (
    <div className={className} style={containerStyleWithFill}>
      {placeholder === "blur" && !isLoaded && (
        <div
          className="absolute inset-0 bg-cover bg-center bg-no-repeat filter blur-[20px] transform scale-110 transition-all duration-700 ease-out"
          style={{
            backgroundImage: `url(${blurDataURLMemo})`,
            backgroundSize: "cover",
            backgroundPosition: "center",
            opacity: isLoaded ? 0 : 1,
            transform: isLoaded ? "scale(1)" : "scale(1.1)",
          }}
          aria-hidden="true"
        />
      )}
      <img
        ref={imgRef}
        src={src}
        alt={alt}
        style={imgStyle}
        draggable={false}
        loading={priority ? "eager" : "lazy"}
        onLoad={() => setIsLoaded(true)}
        onError={() => {
          setHasError(true);
          setIsLoaded(true);
        }}
        decode="async"
      />
    </div>
  );
}