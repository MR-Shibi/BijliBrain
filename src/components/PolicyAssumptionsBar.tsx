"use client";

import { Sun } from "lucide-react";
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
    <section className="panel p-5 sm:p-6" aria-labelledby="policy-title">
      <div className="flex items-center gap-3 border-b border-hairline pb-3.5">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#1C242C] text-[#22C55E] ring-1 ring-white/[0.07]">
          <Sun className="h-4 w-4" strokeWidth={1.75} aria-hidden />
        </span>
        <h2 id="policy-title" className="text-[18px] font-semibold text-ink">
          Solar Policy &amp; Assumptions
        </h2>
      </div>

      <div role="radiogroup" aria-label="Solar policy" className="mt-4 grid gap-3 sm:grid-cols-3">
        {POLICY_OPTIONS.map((opt) => {
          const selected = opt.value === solarPolicy;
          return (
            <button
              key={opt.value}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => onSolarPolicyChange(opt.value)}
              className={`cursor-pointer rounded-2xl p-3.5 text-left transition-all ${
                selected
                  ? "bg-[#1DB954]/12 ring-2 ring-[#22C55E] shadow-[0_0_24px_rgba(34,197,94,0.12)]"
                  : "bg-[#1B232B] ring-1 ring-white/[0.06] hover:bg-[#222B35] hover:ring-white/[0.12]"
              }`}
            >
              <span className="flex items-center gap-2">
                <span className={`led ${selected ? "" : "led-off"}`} aria-hidden />
                <span className={`text-[13px] font-semibold ${selected ? "text-[#4ADE80]" : "text-ink"}`}>{opt.label}</span>
              </span>
              {opt.recommended ? (
                <span className="mt-2 inline-block rounded-full bg-[#1DB954]/20 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.08em] text-[#4ADE80] ring-1 ring-[#22C55E]/35">
                  Recommended
                </span>
              ) : null}
              <span className="mt-2 block text-[13px] font-medium leading-snug text-muted">{opt.description}</span>
            </button>
          );
        })}
      </div>

      <div className="mt-5 flex flex-col gap-2.5 border-t border-hairline pt-4 sm:flex-row sm:items-center sm:gap-4">
        <span className="eyebrow shrink-0">Slab calculation</span>
        <SegmentedControl ariaLabel="Slab calculation mode" options={SLAB_OPTIONS} value={slabCalcMode} onValueChange={onSlabCalcModeChange} />
        <p className="text-[13px] text-muted">{SLAB_EXPLANATION[slabCalcMode]}</p>
      </div>
    </section>
  );
}
