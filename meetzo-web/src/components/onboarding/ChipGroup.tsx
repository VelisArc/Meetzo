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
      <label className="mb-2 flex items-baseline justify-between text-[12px] font-medium text-primary">
        <span>{label}</span>
        <span className="text-[10px] font-normal text-primary-muted">{count}</span>
      </label>
      <div className="flex flex-wrap gap-1.5">
        {options.map((opt) => {
          const active = selected.includes(opt.value);
          return (
            <button
              key={opt.value}
              type="button"
              aria-pressed={active}
              onClick={() => onToggle(opt.value)}
              className={`border px-3 py-1.5 text-[11px] font-medium transition-colors ${
                active
                  ? "border-primary bg-primary text-white"
                  : "border-primary/15 bg-surface text-primary-muted hover:border-primary/40 hover:text-primary"
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
