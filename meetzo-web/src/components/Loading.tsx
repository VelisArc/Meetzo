"use client";

import type { CSSProperties, ReactNode } from "react";

type LoaderSize = "sm" | "md" | "lg";

const RING: Record<LoaderSize, string> = {
  sm: "h-4 w-4 border-[1.5px]",
  md: "h-7 w-7 border-2",
  lg: "h-10 w-10 border-2",
};

const LABEL: Record<LoaderSize, string> = {
  sm: "text-[11px]",
  md: "text-xs",
  lg: "text-sm",
};

/**
 * Minimal ring spinner. Reserved for actions that have no stable layout to
 * preview (buttons, destructive confirms). Page and section loads use the
 * skeleton components below — a spinner over an empty page is the thing users
 * read as "slow", while a skeleton tells them what is about to appear.
 */
export function Loading({
  label,
  size = "md",
  fullScreen = false,
  className = "",
}: {
  label?: string;
  size?: LoaderSize;
  fullScreen?: boolean;
  className?: string;
}) {
  const content = (
    <div role="status" aria-live="polite" className={`flex flex-col items-center gap-3 ${className}`}>
      <span
        aria-hidden
        className={`inline-block rounded-full border-primary/15 border-t-primary animate-spin-ring ${RING[size]}`}
      />
      {label ? <p className={`font-medium tracking-wide text-primary-muted ${LABEL[size]}`}>{label}</p> : null}
      <span className="sr-only">{label || "Loading"}</span>
    </div>
  );

  if (fullScreen) {
    return <div className="flex min-h-[50vh] w-full items-center justify-center">{content}</div>;
  }
  return content;
}

/**
 * Inline button spinner — inherits the button's text colour.
 */
export function Spinner({ size = 16, className = "" }: { size?: number; className?: string }) {
  return (
    <span
      aria-hidden
      className={`inline-block shrink-0 rounded-full animate-spin-ring ${className}`}
      style={{
        width: size,
        height: size,
        border: "2px solid color-mix(in srgb, currentColor 24%, transparent)",
        borderTopColor: "currentColor",
      }}
    />
  );
}

/**
 * Shimmer block. The sweep is a single composited transform (no background
 * repaint) and is disabled under prefers-reduced-motion in globals.css.
 */
export function Skeleton({ className = "", style }: { className?: string; style?: CSSProperties }) {
  return <div aria-hidden className={`ui-skeleton ${className}`} style={style} />;
}

export function SkeletonText({ lines = 2, className = "" }: { lines?: number; className?: string }) {
  return (
    <div aria-hidden className={`space-y-2 ${className}`}>
      {Array.from({ length: lines }).map((_, index) => (
        <Skeleton
          key={index}
          className={`h-3 rounded-[3px] ${index === lines - 1 ? "w-2/3" : "w-full"}`}
        />
      ))}
    </div>
  );
}

/** Route-level fallback: the shape of a signed-in page, not a spinner. */
export function PageSkeleton() {
  return (
    <div role="status" aria-busy="true" className="mx-auto w-full max-w-6xl px-4 pb-16 pt-5 sm:px-6">
      <span className="sr-only">Loading page</span>
      <div className="mb-6 flex items-end justify-between gap-4">
        <div className="space-y-2.5">
          <Skeleton className="h-6 w-40 rounded-[4px]" />
          <Skeleton className="h-3 w-64 max-w-[70vw] rounded-[3px]" />
        </div>
        <Skeleton className="h-9 w-24 rounded-[6px]" />
      </div>
      <div className="mb-5 flex gap-2">
        <Skeleton className="h-8 w-24 rounded-full" />
        <Skeleton className="h-8 w-24 rounded-full" />
        <Skeleton className="h-8 w-24 rounded-full" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 6 }).map((_, index) => (
          <div key={index} className="border border-black/[0.06] bg-surface p-3">
            <Skeleton className="mb-3 aspect-[4/3] w-full rounded-[4px]" />
            <Skeleton className="mb-2 h-3.5 w-2/3 rounded-[3px]" />
            <Skeleton className="h-3 w-1/2 rounded-[3px]" />
          </div>
        ))}
      </div>
    </div>
  );
}

/** Discover deck placeholder, sized like the swipe card it replaces. */
export function DeckSkeleton() {
  return (
    <div role="status" aria-busy="true" className="flex h-[calc(100vh-8rem)] flex-col items-center justify-center px-4">
      <span className="sr-only">Finding people near you</span>
      <div className="w-full max-w-sm">
        <Skeleton className="aspect-[3/4] w-full rounded-[10px]" />
        <div className="mt-4 space-y-2.5">
          <Skeleton className="h-5 w-1/2 rounded-[4px]" />
          <Skeleton className="h-3.5 w-3/4 rounded-[3px]" />
        </div>
        <div className="mt-6 flex items-center justify-center gap-5">
          <Skeleton className="h-12 w-12 rounded-full" />
          <Skeleton className="h-12 w-12 rounded-full" />
          <Skeleton className="h-12 w-12 rounded-full" />
        </div>
      </div>
    </div>
  );
}

/** Rows with an avatar — matches, activity, blocked users, search results. */
export function ListSkeleton({ rows = 6, avatar = true }: { rows?: number; avatar?: boolean }) {
  return (
    <div role="status" aria-busy="true" className="divide-y divide-black/[0.05]">
      <span className="sr-only">Loading list</span>
      {Array.from({ length: rows }).map((_, index) => (
        <div key={index} className="flex items-center gap-3 py-3.5">
          {avatar ? <Skeleton className="h-11 w-11 shrink-0 rounded-full" /> : null}
          <div className="min-w-0 flex-1 space-y-2">
            <Skeleton className={`h-3.5 rounded-[3px] ${index % 3 === 0 ? "w-1/3" : "w-1/2"}`} />
            <Skeleton className="h-3 w-2/3 rounded-[3px]" />
          </div>
          <Skeleton className="h-3 w-10 shrink-0 rounded-[3px]" />
        </div>
      ))}
    </div>
  );
}

/** Conversation list + message pane. */
export function ChatSkeleton() {
  return (
    <div role="status" aria-busy="true" className="flex min-h-0 flex-1 overflow-hidden">
      <span className="sr-only">Loading conversations</span>
      <aside className="hidden w-80 shrink-0 border-e border-black/[0.06] p-4 md:block">
        <Skeleton className="mb-4 h-9 w-full rounded-[6px]" />
        <ListSkeleton rows={7} />
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-center gap-3 border-b border-black/[0.06] px-4 py-3.5">
          <Skeleton className="h-9 w-9 rounded-full" />
          <div className="space-y-2">
            <Skeleton className="h-3.5 w-32 rounded-[3px]" />
            <Skeleton className="h-2.5 w-20 rounded-[3px]" />
          </div>
        </div>
        <div className="flex-1 space-y-4 p-4 sm:p-6">
          <Skeleton className="h-10 w-2/5 rounded-[12px]" />
          <Skeleton className="ms-auto h-10 w-1/2 rounded-[12px]" />
          <Skeleton className="h-10 w-1/3 rounded-[12px]" />
          <Skeleton className="ms-auto h-16 w-3/5 rounded-[12px]" />
          <Skeleton className="h-10 w-2/5 rounded-[12px]" />
        </div>
        <div className="border-t border-black/[0.06] p-4">
          <Skeleton className="h-10 w-full rounded-[6px]" />
        </div>
      </div>
    </div>
  );
}

/** Banner, avatar and field rows for the profile screen. */
export function ProfileSkeleton() {
  return (
    <div role="status" aria-busy="true" className="mx-auto w-full max-w-3xl px-4 pb-16 pt-5">
      <span className="sr-only">Loading profile</span>
      <Skeleton className="h-36 w-full rounded-[8px] sm:h-44" />
      <div className="-mt-9 flex items-end gap-4 px-4">
        <Skeleton className="h-20 w-20 shrink-0 rounded-full ring-4 ring-surface" />
        <div className="mb-2 flex-1 space-y-2.5">
          <Skeleton className="h-5 w-40 rounded-[4px]" />
          <Skeleton className="h-3 w-56 max-w-full rounded-[3px]" />
        </div>
      </div>
      <div className="mt-6 grid gap-4 sm:grid-cols-2">
        {Array.from({ length: 4 }).map((_, index) => (
          <div key={index} className="border border-black/[0.06] p-4">
            <Skeleton className="mb-3 h-3 w-24 rounded-[3px]" />
            <Skeleton className="h-9 w-full rounded-[5px]" />
          </div>
        ))}
      </div>
      <div className="mt-4 border border-black/[0.06] p-4">
        <Skeleton className="mb-3 h-3 w-20 rounded-[3px]" />
        <SkeletonText lines={3} />
      </div>
    </div>
  );
}

/** Convenience wrapper so a section can opt in without repeating markup. */
export function SectionSkeleton({ children, className = "" }: { children?: ReactNode; className?: string }) {
  return (
    <div role="status" aria-busy="true" className={`p-4 ${className}`}>
      {children ?? <ListSkeleton rows={5} />}
    </div>
  );
}
