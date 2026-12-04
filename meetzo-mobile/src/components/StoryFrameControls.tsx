"use client";

import { useTranslations } from "next-intl";
import { defaultStoryFrame, type StoryFrame } from "@/lib/storyFrame";

const edges = { top: "bottom", right: "left", bottom: "top", left: "right" } as const;

export default function StoryFrameControls({ frame, source, onChange }: { frame: StoryFrame; source: number; onChange: (frame: StoryFrame) => void }) {
  const t = useTranslations("storyEditor");
  return (
    <div className="mt-2 max-h-[35dvh] space-y-3 overflow-y-auto rounded-2xl bg-white p-3 text-slate-950">
      <div className="flex flex-wrap gap-2">
        {([["portrait", 9 / 16], ["square", 1], ["landscape", 16 / 9]] as const).map(([label, ratio]) => (
          <button type="button" key={label} disabled={!source} className="rounded-lg border px-3 py-2 text-xs font-bold disabled:opacity-50" onClick={() => {
            const horizontal = Math.min(45, Math.max(0, Math.round(50 * (1 - ratio / source))));
            const vertical = Math.min(45, Math.max(0, Math.round(50 * (1 - source / ratio))));
            onChange({ ...frame, left: horizontal, right: horizontal, top: vertical, bottom: vertical, rotation: 0 });
          }}>{t(label)}</button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-x-3 gap-y-2">
        {(Object.keys(edges) as (keyof typeof edges)[]).map((edge) => (
          <label key={edge} className="text-xs font-bold">
            {t(edge)} {frame[edge]}%
            <input type="range" min={0} max={Math.min(80, 90 - frame[edges[edge]])} value={frame[edge]} onChange={(event) => onChange({ ...frame, [edge]: Number(event.target.value) })} className="block w-full accent-fuchsia-700" />
          </label>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="rounded-lg border px-3 py-2 text-xs font-bold" onClick={() => onChange({ ...frame, rotation: (frame.rotation + 90) % 360 })}>{t("rotate")}</button>
        <button type="button" className="rounded-lg border px-3 py-2 text-xs font-bold" onClick={() => onChange(defaultStoryFrame)}>{t("reset")}</button>
        <label className="text-xs font-bold">{t("size")} <select className="min-h-9 rounded-lg border bg-white px-2" value={frame.size} onChange={(event) => onChange({ ...frame, size: Number(event.target.value) })}><option value={0}>{t("original")}</option><option value={480}>480 px</option><option value={720}>720 px</option><option value={960}>960 px</option></select></label>
      </div>
    </div>
  );
}
