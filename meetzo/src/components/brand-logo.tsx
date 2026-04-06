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
    <div className={["flex items-center gap-3 group", className].filter(Boolean).join(" ")}>
      <Image
        src="/brand/meetzo-mark.png"
        alt="Meetzo logo"
        width={56}
        height={56}
        priority
        className={["h-11 w-11 object-contain transition-transform duration-500 group-hover:scale-110 group-hover:-rotate-3", markClassName].filter(Boolean).join(" ")}
      />
      <div>
        <span className={["block font-heading text-xl font-bold tracking-tight text-foreground", titleClassName].filter(Boolean).join(" ")}>
          Meetzo
        </span>
        {showTagline ? (
          <span
            className={[
              "hidden text-[11px] font-semibold uppercase tracking-[0.25em] text-secondary sm:block",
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
