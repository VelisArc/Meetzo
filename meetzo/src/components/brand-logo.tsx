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
        className={["h-11 w-11 object-contain transition-transform duration-500 group-hover:scale-110 group-hover:-rotate-3 drop-shadow-[0_0_12px_rgba(124,58,237,0.5)]", markClassName].filter(Boolean).join(" ")}
      />
      <div>
        <span className={["block font-heading text-xl font-bold tracking-tight text-transparent bg-clip-text bg-gradient-to-r from-white via-[#f0f0f5] to-[#c2c2d6] drop-shadow-lg", titleClassName].filter(Boolean).join(" ")}>
          Meetzo
        </span>
        {showTagline ? (
          <span
            className={[
              "hidden text-[11px] font-bold uppercase tracking-[0.25em] text-brand-cyan sm:block drop-shadow-[0_0_5px_rgba(6,214,160,0.3)]",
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
