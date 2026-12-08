"use client";

import { Clock, Zap } from "lucide-react";
import SegmentedControl, { type SegmentOption } from "@/components/ui/SegmentedControl";
import { WAPDA_DEFAULT_TOU } from "@/data/tariffs";
import { formatTime12h } from "@/lib/format";
import type { PeakWindowConfig, ProviderType, SeasonType } from "@/types/bijli";

const PROVIDER_OPTIONS: readonly SegmentOption<ProviderType>[] = [
  { value: "K-Electric", label: "K-Electric" },
  { value: "WAPDA_DISCO", label: "WAPDA / DISCO" },
];

const SEASON_OPTIONS: readonly SegmentOption<SeasonType>[] = [
  { value: "winter", label: "Winter: Nov–Mar" },
  { value: "summer", label: "Summer: Apr–Oct" },
];

const SEASON_LABEL: Record<SeasonType, string> = {
  winter: "Winter: Nov–Mar",
  summer: "Summer: Apr–Oct",
};

interface HeaderBarProps {
  provider: ProviderType;
  season: SeasonType;
  activePeakWindow: PeakWindowConfig;
  customPeakStart?: string;
  customPeakEnd?: string;
  onProviderChange: (provider: ProviderType) => void;
  onSeasonChange: (season: SeasonType) => void;
  onCustomPeakChange: (start: string, end: string) => void;
}

export default function HeaderBar({
  provider,
  season,
  activePeakWindow,
  customPeakStart,
  customPeakEnd,
  onProviderChange,
  onSeasonChange,
  onCustomPeakChange,
}: HeaderBarProps) {
  const isWapda = provider === "WAPDA_DISCO";
  const providerName = isWapda ? "WAPDA / DISCO" : "K-Electric";
  const startValue = customPeakStart ?? WAPDA_DEFAULT_TOU.start;
  const endValue = customPeakEnd ?? WAPDA_DEFAULT_TOU.end;

  return (
    <header className="bg-slate-900 text-white">
      <div className="mx-auto flex max-w-7xl flex-col gap-5 px-4 py-5 sm:px-6 lg:flex-row lg:items-center lg:justify-between lg:px-8">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-500 text-slate-900">
            <Zap className="h-6 w-6" strokeWidth={2.5} aria-hidden />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight">BijliBrain</h1>
            <p className="text-sm text-slate-300">Educational Bill-Simulation &amp; Load-Shifting Planner</p>
          </div>
        </div>

        <div className="flex flex-col gap-3 lg:items-end">
          <div className="flex flex-wrap items-center gap-2">
            <SegmentedControl
              ariaLabel="Electricity provider"
              tone="dark"
              options={PROVIDER_OPTIONS}
              value={provider}
              onValueChange={onProviderChange}
            />
            <SegmentedControl
              ariaLabel="Season"
              tone="dark"
              options={SEASON_OPTIONS}
              value={season}
              onValueChange={onSeasonChange}
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              className="inline-flex items-center gap-2 rounded-xl bg-amber-400 px-3.5 py-2 text-sm font-bold text-slate-900 shadow-sm"
              aria-live="polite"
            >
              <Clock className="h-4 w-4" strokeWidth={2.5} aria-hidden />
              <span>
                {providerName} Peak: {formatTime12h(activePeakWindow.start)} – {formatTime12h(activePeakWindow.end)}{" "}
                <span className="font-semibold">({SEASON_LABEL[season]})</span>
              </span>
            </div>

            {isWapda ? (
              <div className="flex items-center gap-2 rounded-xl bg-slate-800 px-3 py-1.5 ring-1 ring-slate-700">
                <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-300">
                  Start
                  <input
                    type="time"
                    value={startValue}
                    onChange={(e) => e.target.value && onCustomPeakChange(e.target.value, endValue)}
                    className="rounded-md bg-white px-2 py-1 text-sm font-semibold text-slate-900"
                  />
                </label>
                <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-300">
                  End
                  <input
                    type="time"
                    value={endValue}
                    onChange={(e) => e.target.value && onCustomPeakChange(startValue, e.target.value)}
                    className="rounded-md bg-white px-2 py-1 text-sm font-semibold text-slate-900"
                  />
                </label>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </header>
  );
}
