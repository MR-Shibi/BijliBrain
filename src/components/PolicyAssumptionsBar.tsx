"use client";

import { Scale, Sun } from "lucide-react";
import SegmentedControl, { type SegmentOption } from "@/components/ui/SegmentedControl";
import { SOLAR_BUYBACK_RATE_2026_PKR } from "@/data/tariffs";
import type { SlabCalcMode, SolarPolicyMode } from "@/types/bijli";

interface PolicyOption {
  value: SolarPolicyMode;
  label: string;
  description: string;
  recommended?: boolean;
}

const POLICY_OPTIONS: readonly PolicyOption[] = [
  {
    value: "self_consumption",
    label: "Self-Consumption",
    description: "Counts only load you move into solar hours, never cancels evening peak units 1:1.",
    recommended: true,
  },
  {
    value: "net_billing_2026",
    label: "Net Billing 2026",
    description: `Exports are credited separately at Rs. ${SOLAR_BUYBACK_RATE_2026_PKR.toFixed(2)}/kWh, with no 1:1 peak cancellation.`,
  },
  {
    value: "legacy_net_metering",
    label: "Legacy Net Metering",
    description: "Exports offset off-peak units only. Evening peak units stay at the peak rate.",
  },
];

const SLAB_OPTIONS: readonly SegmentOption<SlabCalcMode>[] = [
  { value: "marginal_rate", label: "Marginal rate" },
  { value: "slab_wide", label: "Slab-wide" },
];

const SLAB_EXPLANATION: Record<SlabCalcMode, string> = {
  marginal_rate: "Conservative: only the units you actually remove are priced.",
  slab_wide: "Adds a capped bonus (max 25% extra) when you drop below a slab boundary.",
};

interface PolicyAssumptionsBarProps {
  solarPolicy: SolarPolicyMode;
  slabCalcMode: SlabCalcMode;
  onSolarPolicyChange: (mode: SolarPolicyMode) => void;
  onSlabCalcModeChange: (mode: SlabCalcMode) => void;
}

export default function PolicyAssumptionsBar({
  solarPolicy,
  slabCalcMode,
  onSolarPolicyChange,
  onSlabCalcModeChange,
}: PolicyAssumptionsBarProps) {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6" aria-labelledby="policy-title">
      <h2 id="policy-title" className="flex items-center gap-2 text-lg font-bold text-slate-900">
        <Sun className="h-5 w-5 text-emerald-600" aria-hidden />
        Solar Policy &amp; Assumptions
      </h2>

      <div role="radiogroup" aria-label="Solar policy" className="mt-4 grid gap-2 sm:grid-cols-3">
        {POLICY_OPTIONS.map((opt) => {
          const selected = opt.value === solarPolicy;
          return (
            <button
              key={opt.value}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => onSolarPolicyChange(opt.value)}
              className={`rounded-xl p-3 text-left transition-colors ${
                selected
                  ? "bg-emerald-50 ring-2 ring-emerald-600"
                  : "bg-white ring-1 ring-slate-200 hover:bg-slate-50 hover:ring-slate-300"
              }`}
            >
              <span className="flex flex-wrap items-center gap-1.5">
                <span className={`text-sm font-bold ${selected ? "text-emerald-900" : "text-slate-900"}`}>{opt.label}</span>
                {opt.recommended ? (
                  <span className="rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white">
                    Recommended
                  </span>
                ) : null}
              </span>
              <span className="mt-1 block text-xs leading-snug text-slate-600">{opt.description}</span>
            </button>
          );
        })}
      </div>

      <div className="mt-4 flex flex-col gap-2 border-t border-slate-100 pt-4 sm:flex-row sm:items-center sm:gap-4">
        <span className="flex shrink-0 items-center gap-1.5 whitespace-nowrap text-sm font-semibold text-slate-700">
          <Scale className="h-4 w-4 text-slate-500" aria-hidden />
          Slab calculation
        </span>
        <SegmentedControl
          ariaLabel="Slab calculation mode"
          options={SLAB_OPTIONS}
          value={slabCalcMode}
          onValueChange={onSlabCalcModeChange}
        />
        <p className="text-xs text-slate-600">{SLAB_EXPLANATION[slabCalcMode]}</p>
      </div>
    </section>
  );
}
