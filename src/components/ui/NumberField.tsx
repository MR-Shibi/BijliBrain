"use client";

import { useId, useState } from "react";

interface NumberFieldProps {
  label: string;
  value: number;
  onValueChange: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  suffix?: string;
  hint?: string;
  className?: string;
}

/**
 * Numeric input that keeps a local draft so users can clear or partially type
 * a value ("12.") without it snapping back. Valid values commit instantly.
 */
export default function NumberField({
  label,
  value,
  onValueChange,
  min = 0,
  max,
  step = 1,
  suffix,
  hint,
  className = "",
}: NumberFieldProps) {
  const id = useId();
  const [draft, setDraft] = useState(String(value));
  const [committed, setCommitted] = useState(value);

  // Sync when the value changes from outside (sample load, reset, clamping).
  if (value !== committed) {
    setCommitted(value);
    setDraft(String(value));
  }

  const commit = (raw: string) => {
    setDraft(raw);
    if (raw.trim() === "") return;
    const n = Number(raw);
    if (!Number.isFinite(n)) return;
    const clamped = Math.min(max ?? Number.POSITIVE_INFINITY, Math.max(min, n));
    setCommitted(clamped);
    onValueChange(clamped);
  };

  return (
    <div className={className}>
      <label htmlFor={id} className="block text-xs font-semibold uppercase tracking-wide text-slate-600">
        {label}
      </label>
      <div className="mt-1 flex items-center rounded-lg border border-slate-300 bg-white focus-within:border-emerald-600 focus-within:ring-2 focus-within:ring-emerald-600/20">
        <input
          id={id}
          type="number"
          inputMode="decimal"
          min={min}
          max={max}
          step={step}
          value={draft}
          onChange={(e) => commit(e.target.value)}
          onBlur={() => setDraft(String(value))}
          className="w-full min-w-0 rounded-lg bg-transparent px-3 py-2 text-base font-semibold tabular-nums text-slate-900 outline-none"
        />
        {suffix ? <span className="pr-3 text-sm font-medium text-slate-500">{suffix}</span> : null}
      </div>
      {hint ? <p className="mt-1 text-xs text-slate-500">{hint}</p> : null}
    </div>
  );
}
