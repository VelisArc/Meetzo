"use client";

import Image from "next/image";

type BrandLogoProps = {
  className?: string;
  markClassName?: string;
  titleClassName?: string;
  taglineClassName?: string;
  showTagline?: boolean;
  taglineText?: string;
};

export function BrandLogo({
  className = "",
  markClassName = "",
  titleClassName = "",
  taglineClassName = "",
  showTagline = true,
  taglineText = "Verified random chat",
}: BrandLogoProps) {
  return (
    <div className={["flex items-center gap-3", className].filter(Boolean).join(" ")}>
      <Image
        src="/brand/meetzo-mark.png"
        alt="Meetzo logo"
        width={56}
        height={56}
        priority
        className={["h-11 w-11 object-contain", markClassName].filter(Boolean).join(" ")}
      />
      <div>
        <span className={["block font-heading text-lg font-semibold tracking-tight text-slate-950", titleClassName].filter(Boolean).join(" ")}>
          Meetzo
        </span>
        {showTagline ? (
          <span
            className={[
              "hidden text-[11px] font-medium uppercase tracking-[0.22em] text-slate-400 sm:block",
              taglineClassName,
            ]
              .filter(Boolean)
              .join(" ")}
          >
            {taglineText}
          </span>
        ) : null}
      </div>
    </div>
  );
}
