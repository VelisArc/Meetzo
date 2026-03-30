"use client";

import Image from "next/image";
import { UserRound } from "lucide-react";

type ProfileAvatarProps = {
  src?: string | null;
  alt: string;
  className?: string;
  iconClassName?: string;
};

export function ProfileAvatar({ src, alt, className = "", iconClassName = "" }: ProfileAvatarProps) {
  const wrapperClassName = [
    "relative flex shrink-0 items-center justify-center overflow-hidden rounded-full border border-black/10 bg-[#f3efe8] text-slate-500",
    className,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div className={wrapperClassName}>
      {src ? (
        <Image src={src} alt={alt} fill unoptimized sizes="160px" className="object-cover" />
      ) : (
        <UserRound className={["h-1/2 w-1/2", iconClassName].filter(Boolean).join(" ")} />
      )}
    </div>
  );
}
