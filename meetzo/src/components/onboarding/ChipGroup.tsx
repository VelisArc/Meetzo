"use client";

interface ChipOption {
  value: string;
  label: string;
}

export default function ChipGroup({ label, options, selected, onToggle, count }: {
  label: string; options: ChipOption[]; selected: string[]; onToggle: (v: string) => void; count: string;
}) {
  return (
    <div>
      <label className="block text-[11px] font-semibold text-gray-400 uppercase tracking-wider mb-1.5">{label} <span className="font-normal normal-case text-gray-300">({count})</span></label>
      <div className="flex flex-wrap gap-1.5">
        {options.map((opt) => {
          const active = selected.includes(opt.value);
          return (
            <button key={opt.value} type="button" onClick={() => onToggle(opt.value)}
              className={`px-3 py-1.5 text-[11px] font-medium rounded-full border transition-all ${active ? "border-gray-900 bg-gray-900 text-white" : "border-gray-200 bg-white text-gray-500 hover:border-gray-400"}`}
            >{opt.label}</button>
          );
        })}
      </div>
    </div>
  );
}