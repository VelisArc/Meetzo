"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";
import { apiFetch } from "@/lib/database";
import type { ProfilePromptAnswer } from "@/types/profile";

interface Prompt {
  id: string;
  category: string;
  promptText: string;
  hint: string;
}

interface Slot { promptId: string; answerText: string }

export default function ProfilePromptAnswersEditor({ onSaved }: { onSaved?: (answers: ProfilePromptAnswer[]) => void }) {
  const t = useTranslations("profile");
  const tc = useTranslations("common");
  const [prompts, setPrompts] = useState<Prompt[]>([]);
  const [slots, setSlots] = useState<Slot[]>(Array.from({ length: 3 }, () => ({ promptId: "", answerText: "" })));
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  const [saved, setSaved] = useState(false);
  const [hasFlaggedAnswer, setHasFlaggedAnswer] = useState(false);
  const [flaggedPromptIds, setFlaggedPromptIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    let cancelled = false;
    void apiFetch("/api/profile/prompts").then(async (response) => {
      const data = await response.json().catch(() => ({})) as {
        prompts?: Prompt[];
        answers?: ProfilePromptAnswer[];
      };
      if (!response.ok || !Array.isArray(data.prompts) || !Array.isArray(data.answers)) throw new Error("profile_prompts_unavailable");
      if (cancelled) return;
      const next = data.answers.slice(0, 3);
      setPrompts(data.prompts);
      setSlots(Array.from({ length: 3 }, (_, index) => ({
        promptId: next[index]?.promptId || "",
        answerText: next[index]?.answerText || "",
      })));
      setHasFlaggedAnswer(data.answers.some((answer) => answer.status === "flagged"));
      setFlaggedPromptIds(new Set(data.answers.filter((answer) => answer.status === "flagged").map((answer) => answer.promptId)));
    }).catch(() => {
      if (!cancelled) setError(true);
    }).finally(() => {
      if (!cancelled) setLoading(false);
    });
    return () => { cancelled = true; };
  }, []);

  const updateSlot = (index: number, patch: Partial<Slot>) => {
    setSlots((current) => current.map((slot, slotIndex) => slotIndex === index ? { ...slot, ...patch } : slot));
    setSaved(false);
  };

  const save = async () => {
    if (saving) return;
    setSaving(true);
    setError(false);
    setSaved(false);
    try {
      const answers = slots
        .map((slot) => ({ promptId: slot.promptId.trim(), answerText: slot.answerText.trim() }))
        .filter((slot) => slot.promptId && slot.answerText && !flaggedPromptIds.has(slot.promptId));
      const response = await apiFetch("/api/profile/prompts", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ answers }),
      });
      const data = await response.json().catch(() => ({})) as { answers?: ProfilePromptAnswer[] };
      if (!response.ok || !Array.isArray(data.answers)) throw new Error("profile_prompts_save_failed");
      onSaved?.(data.answers);
      setHasFlaggedAnswer(data.answers.some((answer) => answer.status === "flagged"));
      setFlaggedPromptIds(new Set(data.answers.filter((answer) => answer.status === "flagged").map((answer) => answer.promptId)));
      setSaved(true);
    } catch {
      setError(true);
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="space-y-3 rounded-2xl border border-black/[0.07] bg-surface p-4" aria-labelledby="profile-prompts-title">
      <div>
        <h3 id="profile-prompts-title" className="text-[15px] font-semibold text-primary">{t("promptsTitle")}</h3>
        <p className="mt-1 text-xs leading-relaxed text-primary-muted">{t("promptsHint")}</p>
      </div>
      {loading ? (
        <p className="flex items-center justify-center gap-2 py-4 text-xs text-primary-muted"><Loader2 size={15} className="animate-spin" />{tc("loading")}</p>
      ) : error && prompts.length === 0 ? (
        <p role="alert" className="rounded-xl bg-rose-50 p-3 text-xs text-rose-700">{t("promptsError")}</p>
      ) : (
        <>
          {hasFlaggedAnswer && <p className="rounded-xl bg-amber-50 p-3 text-xs text-amber-900">{t("promptsFlagged")}</p>}
          <div className="space-y-3">
            {slots.map((slot, index) => {
              const selectedElsewhere = new Set(slots.filter((_, other) => other !== index).map((item) => item.promptId));
              const flagged = flaggedPromptIds.has(slot.promptId);
              return (
                <div key={index} className="space-y-2 rounded-xl border border-black/[0.06] p-3">
                  <label className="block text-xs font-semibold text-primary" htmlFor={`profile-prompt-${index}`}>{t("promptsSelect")}</label>
                  <select
                    id={`profile-prompt-${index}`}
                    value={slot.promptId}
                    onChange={(event) => updateSlot(index, { promptId: event.target.value })}
                    disabled={flagged}
                    className="min-h-11 w-full rounded-xl border border-black/[0.09] bg-white px-3 text-sm text-primary outline-none focus:border-primary/40"
                  >
                    <option value="">{t("promptsSelect")}</option>
                    {prompts.filter((prompt) => !selectedElsewhere.has(prompt.id) || prompt.id === slot.promptId).map((prompt) => (
                      <option key={prompt.id} value={prompt.id}>{prompt.promptText}</option>
                    ))}
                  </select>
                  <label className="block text-xs font-semibold text-primary" htmlFor={`profile-answer-${index}`}>{t("promptAnswer")}</label>
                  <textarea
                    id={`profile-answer-${index}`}
                    value={slot.answerText}
                    onChange={(event) => updateSlot(index, { answerText: event.target.value })}
                    disabled={flagged}
                    maxLength={300}
                    rows={3}
                    placeholder={t("promptAnswerPlaceholder")}
                    className="w-full resize-y rounded-xl border border-black/[0.09] bg-white p-3 text-sm leading-relaxed text-primary outline-none placeholder:text-primary/35 focus:border-primary/40"
                  />
                  <p className="text-right text-[10px] text-primary-muted">{slot.answerText.length}/300</p>
                </div>
              );
            })}
          </div>
          {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-xs text-rose-700">{t("promptsError")}</p>}
          {saved && <p role="status" className="text-xs font-medium text-emerald-700">{t("promptsSaved")}</p>}
          <button type="button" onClick={() => void save()} disabled={saving} className="inline-flex min-h-10 items-center gap-2 rounded-full bg-primary px-4 text-xs font-semibold text-white disabled:opacity-50">
            {saving && <Loader2 size={14} className="animate-spin" />}{saving ? tc("saving") : t("promptsSave")}
          </button>
        </>
      )}
    </section>
  );
}
