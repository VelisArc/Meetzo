"use client";

import { useState } from "react";
import { Copy, Gift } from "lucide-react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";

export default function ProfileUid({ uid, canSendGift = false }: { uid: string; canSendGift?: boolean }) {
  const t = useTranslations("common");
  const tw = useTranslations("wallet");
  const [status, setStatus] = useState<{ uid: string; copied: boolean } | null>(null);
  if (!uid) return null;

  async function copyUid() {
    try {
      await navigator.clipboard.writeText(uid);
      setStatus({ uid, copied: true });
    } catch {
      setStatus({ uid, copied: false });
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2 rounded-xl border border-black/10 bg-white px-3 py-2 text-xs text-gray-700">
      <span className="shrink-0 font-bold text-gray-600">UID</span>
      <code dir="ltr" className="min-w-0 flex-1 select-all break-all">{uid}</code>
      <button type="button" onClick={() => void copyUid()}
        className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-gray-100 px-3 font-semibold">
        <Copy size={13} aria-hidden="true" />{t("copy")}
      </button>
      {canSendGift && <Link href={{ pathname: "/gifts", query: { to: uid } }}
        className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-rose-50 px-3 font-semibold text-rose-800">
        <Gift size={14} aria-hidden="true" />{tw("sendGift")}
      </Link>}
      {status?.uid === uid && <span role="status" className="basis-full text-xs">{t(status.copied ? "copied" : "error")}</span>}
    </div>
  );
}
