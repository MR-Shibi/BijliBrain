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
 * Numeric input in an inset well. Keeps a local draft so users can clear or
 * partially type a value ("12.") without it snapping back. Valid values commit instantly.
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
      <label htmlFor={id} className="eyebrow block">
        {label}
      </label>
      <div className="field mt-1.5">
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
          className="num w-full min-w-0 bg-transparent px-3.5 text-[15px] font-medium text-ink"
        />
        {suffix ? <span className="pr-3.5 text-[11px] font-semibold tracking-wide text-muted">{suffix}</span> : null}
      </div>
      {hint ? <p className="mt-1 text-[11px] text-muted">{hint}</p> : null}
    </div>
  );
}
