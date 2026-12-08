"use client";

import PeakArcGauge from "@/components/instruments/PeakArcGauge";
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
    <header className="border-b border-hairline bg-header">
      <div className="mx-auto flex max-w-7xl flex-col gap-4 px-4 py-3 sm:px-6 lg:flex-row lg:items-center lg:justify-between lg:px-8">
        <div>
          <h1 className="flex items-center gap-2.5 text-[24px] font-bold leading-none text-ink">
            <span className="led" aria-hidden />
            BijliBrain
          </h1>
          <p className="mt-1.5 text-[13px] text-muted">Educational Bill-Simulation &amp; Load-Shifting Planner</p>
        </div>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-5 lg:justify-end">
          <div className="flex flex-col gap-2 lg:items-end">
            <div className="flex flex-wrap items-center gap-2">
              <SegmentedControl ariaLabel="Electricity provider" options={PROVIDER_OPTIONS} value={provider} onValueChange={onProviderChange} />
              <SegmentedControl ariaLabel="Season" options={SEASON_OPTIONS} value={season} onValueChange={onSeasonChange} />
            </div>

            {isWapda ? (
              <div className="flex items-center gap-3">
                <label className="eyebrow flex items-center gap-2">
                  Start
                  <span className="field !min-h-9 px-2">
                    <input
                      type="time"
                      value={startValue}
                      onChange={(e) => e.target.value && onCustomPeakChange(e.target.value, endValue)}
                      className="num bg-transparent text-[13px] font-medium normal-case tracking-normal text-ink"
                    />
                  </span>
                </label>
                <label className="eyebrow flex items-center gap-2">
                  End
                  <span className="field !min-h-9 px-2">
                    <input
                      type="time"
                      value={endValue}
                      onChange={(e) => e.target.value && onCustomPeakChange(startValue, e.target.value)}
                      className="num bg-transparent text-[13px] font-medium normal-case tracking-normal text-ink"
                    />
                  </span>
                </label>
              </div>
            ) : null}
          </div>

          {/* Active peak window: readout plate + 24-hour dial */}
          <div className="flex items-center gap-3">
            <PeakArcGauge window={activePeakWindow} className="h-[72px] w-[119px] shrink-0 sm:h-20 sm:w-[132px]" />
            <div
              className="rounded-lg bg-peak-fill px-3 py-2 shadow-[inset_0_1px_0_rgba(255,255,255,0.06),inset_3px_0_0_var(--amber)]"
              aria-live="polite"
            >
              <p className="eyebrow !text-peak-soft">{providerName} Peak</p>
              <p className="num mt-0.5 text-[15px] font-semibold text-ink">
                {formatTime12h(activePeakWindow.start)} – {formatTime12h(activePeakWindow.end)}
              </p>
              <p className="text-[11px] text-peak-soft">({SEASON_LABEL[season]})</p>
            </div>
          </div>
        </div>
      </div>
    </header>
  );
}
