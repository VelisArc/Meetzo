"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, MessageCircleHeart, RefreshCw } from "lucide-react";
import { useTranslations } from "next-intl";
import { apiFetch } from "@/lib/database";

/**
 * Conversation starters for one match.
 *
 * The chat composer could always fall back on "hey". This sheet replaces that
 * with openers the member can send in one tap, scoped to the shared context the
 * server can see: what the two of you have in common, and how far the
 * conversation has already gone. Sending an opener logs the use, which is the
 * only way the server can later tell which openers actually get answered.
 */

type Icebreaker = {
  id: string;
  category: string;
  vibe: string;
  text: string;
  needsContext: boolean;
  minIntimacy: number;
  uses: number;
  replyRate: number;
};
type Payload = { icebreakers?: Icebreaker[]; context?: string[]; error?: string };

export default function IcebreakerSheet({
  targetUid,
  onPick,
}: {
  targetUid: string;
  onPick: (text: string) => void;
}) {
  const t = useTranslations("icebreakers");
  const tc = useTranslations("common");
  const [items, setItems] = useState<Icebreaker[]>([]);
  const [context, setContext] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [sent, setSent] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!targetUid) return;
    setLoading(true);
    setError("");
    try {
      const response = await apiFetch(`/api/icebreakers?targetUid=${encodeURIComponent(targetUid)}`);
      const payload = await response.json() as Payload;
      if (!response.ok) throw new Error(payload.error || t("loadFailed"));
      setItems(payload.icebreakers || []);
      setContext(payload.context || []);
    } catch (loadError) {
      setError(loadError instanceof Error && loadError.message ? loadError.message : t("loadFailed"));
    } finally {
      setLoading(false);
    }
  }, [targetUid, t]);

  useEffect(() => { void load(); }, [load]);

  async function pick(item: Icebreaker) {
    setSent(item.id);
    // Record the use first: if the insert fails the opener is still shown, but
    // the server has no record it was ever useful, which is the whole point.
    try {
      await apiFetch("/api/icebreakers/use", {
        method: "POST",
        body: JSON.stringify({ icebreakerId: item.id, targetUid }),
      });
    } catch {
      // A failed usage log must never block a member from sending a message.
    }
    onPick(item.text);
  }

  if (!targetUid) return null;

  return (
    <div className="space-y-2 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3" aria-label={t("title")}>
      <div className="flex items-center justify-between">
        <p className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
          <MessageCircleHeart size={16} aria-hidden="true" />
          {t("title")}
        </p>
        <button
          type="button"
          onClick={() => void load()}
          className="rounded-full p-1.5 text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
          aria-label={tc("refresh")}
        >
          <RefreshCw size={14} aria-hidden="true" />
        </button>
      </div>

      {context.length > 0 ? (
        <p className="text-xs text-[var(--text-tertiary)]">{t("shared", { interests: context.slice(0, 3).join(", ") })}</p>
      ) : null}

      {loading ? <p className="text-sm text-[var(--text-secondary)]"><Loader2 size={14} className="inline animate-spin" aria-hidden="true" /> {tc("loading")}</p> : null}
      {error ? <p role="alert" className="text-sm text-[var(--danger)]">{error}</p> : null}

      {!loading && items.length === 0 && !error ? <p className="text-sm text-[var(--text-secondary)]">{t("empty")}</p> : null}

      <ul className="space-y-2">
        {items.map((item) => (
          <li key={item.id}>
            <button
              type="button"
              onClick={() => pick(item)}
              disabled={sent === item.id}
              className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-left text-sm text-[var(--text-primary)] transition-colors hover:border-[var(--brand)] disabled:opacity-50"
            >
              {item.text}
              <span className="ml-2 text-xs text-[var(--text-tertiary)]">{item.vibe}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
