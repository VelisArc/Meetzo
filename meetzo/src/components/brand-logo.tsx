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
  taglineText = "Adult chat platform",
}: BrandLogoProps) {
  return (
    <div className={["group flex items-center gap-3", className].filter(Boolean).join(" ")}>
      <Image
        src="/brand/meetzo-mark.png"
        alt="Meetzo logo"
        width={56}
        height={56}
        priority
        className={["h-10 w-10 object-contain transition-transform duration-300 group-hover:scale-[1.03]", markClassName].filter(Boolean).join(" ")}
      />
      <div>
        <span className={["block font-heading text-xl font-semibold text-foreground", titleClassName].filter(Boolean).join(" ")}>
          Meetzo
        </span>
        {showTagline ? (
          <span
            className={[
              "hidden text-[11px] font-medium uppercase text-muted sm:block",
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
