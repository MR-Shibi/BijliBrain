"use client";

export interface SegmentOption<T extends string> {
  value: T;
  label: string;
}

interface SegmentedControlProps<T extends string> {
  ariaLabel: string;
  options: readonly SegmentOption<T>[];
  value: T;
  onValueChange: (value: T) => void;
  tone?: "light" | "dark";
}

export default function SegmentedControl<T extends string>({
  ariaLabel,
  options,
  value,
  onValueChange,
  tone = "light",
}: SegmentedControlProps<T>) {
  const track = tone === "dark" ? "bg-slate-800 ring-slate-700" : "bg-slate-100 ring-slate-200";
  const idle = tone === "dark" ? "text-slate-300 hover:text-white" : "text-slate-600 hover:text-slate-900";
  const active = tone === "dark" ? "bg-white text-slate-900 shadow" : "bg-white text-slate-900 shadow ring-1 ring-slate-200";

  return (
    <div role="radiogroup" aria-label={ariaLabel} className={`inline-flex rounded-xl p-1 ring-1 ${track}`}>
      {options.map((opt) => {
        const selected = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onValueChange(opt.value)}
            className={`whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-semibold transition-colors ${selected ? active : idle}`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
