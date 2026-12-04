"use client";

import { RotateCw, RotateCcw } from "lucide-react";
import { useTranslations } from "next-intl";
import { defaultStoryFrame, type StoryFrame } from "@/lib/storyFrame";

const edges = { top: "bottom", right: "left", bottom: "top", left: "right" } as const;

export default function StoryFrameControls({
  frame,
  source,
  onChange,
}: {
  frame: StoryFrame;
  source: number;
  onChange: (frame: StoryFrame) => void;
}) {
  const t = useTranslations("storyEditor");
  return (
    <div className="space-y-3 rounded-2xl border border-white/10 bg-white/5 p-3 text-white">
      <div className="flex flex-wrap items-center gap-1.5">
        {([["portrait", 9 / 16], ["square", 1], ["landscape", 16 / 9]] as const).map(([label, ratio]) => (
          <button
            type="button"
            key={label}
            disabled={!source}
            className="min-h-8 rounded-full border border-white/15 bg-white/10 px-3 text-xs font-semibold text-white transition hover:bg-white/20 disabled:opacity-40"
            onClick={() => {
              const horizontal = Math.min(45, Math.max(0, Math.round(50 * (1 - ratio / source))));
              const vertical = Math.min(45, Math.max(0, Math.round(50 * (1 - source / ratio))));
              onChange({ ...frame, left: horizontal, right: horizontal, top: vertical, bottom: vertical, rotation: 0 });
            }}
          >
            {t(label)}
          </button>
        ))}
        <button
          type="button"
          className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-3 text-xs font-semibold text-white transition hover:bg-white/20"
          onClick={() => onChange({ ...frame, rotation: (frame.rotation + 90) % 360 })}
        >
          <RotateCw size={13} />
          {t("rotate")}
        </button>
        <button
          type="button"
          className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-3 text-xs font-semibold text-white/80 transition hover:bg-white/20"
          onClick={() => onChange({ ...defaultStoryFrame, filter: frame.filter || "original" })}
        >
          <RotateCcw size={13} />
          {t("reset")}
        </button>
      </div>
      <div className="grid grid-cols-2 gap-x-3 gap-y-2">
        {(Object.keys(edges) as (keyof typeof edges)[]).map((edge) => (
          <label key={edge} className="text-[11px] font-semibold text-white/80">
            <span className="flex justify-between">
              <span>{t(edge)}</span>
              <span>{frame[edge]}%</span>
            </span>
            <input
              type="range"
              min={0}
              max={Math.min(80, 90 - frame[edges[edge]])}
              value={frame[edge]}
              onChange={(event) => onChange({ ...frame, [edge]: Number(event.target.value) })}
              className="mt-1 block w-full accent-rose-500"
            />
          </label>
        ))}
      </div>
      <label className="flex items-center justify-between gap-3 text-[11px] font-semibold text-white/80">
        <span>{t("size")}</span>
        <select
          className="min-h-8 rounded-xl border border-white/15 bg-slate-900 px-2.5 text-xs text-white"
          value={frame.size}
          onChange={(event) => onChange({ ...frame, size: Number(event.target.value) })}
        >
          <option value={0}>{t("original")}</option>
          <option value={480}>480 px</option>
          <option value={720}>720 px</option>
          <option value={960}>960 px</option>
        </select>
      </label>
    </div>
  );
}
