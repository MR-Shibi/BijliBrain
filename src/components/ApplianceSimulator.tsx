"use client";

import {
  AirVent,
  BatteryCharging,
  Droplets,
  Flame,
  Minus,
  Moon,
  Plug,
  Plus,
  Shirt,
  Sun,
  WashingMachine,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { formatDecimal } from "@/lib/format";
import type { ApplianceConfig, BillData, UsageWindow } from "@/types/bijli";

/** Share of battery capacity the engine treats as already reflected in the bill. */
const BASELINE_BATTERY_SHARE = 30;
const KW_STEP = 0.05;

const ICONS: Record<string, LucideIcon> = {
  AirVent,
  Droplets,
  Shirt,
  WashingMachine,
  Flame,
};

interface WindowOption {
  value: UsageWindow;
  label: string;
  icon: LucideIcon;
  selectedClass: string;
  idleClass: string;
}

const WINDOW_OPTIONS: readonly WindowOption[] = [
  {
    value: "solar_daytime",
    label: "Solar Daytime",
    icon: Sun,
    selectedClass: "bg-emerald-600 text-white ring-emerald-600",
    idleClass: "bg-white text-emerald-800 ring-emerald-200 hover:bg-emerald-50",
  },
  {
    value: "off_peak",
    label: "Off-Peak",
    icon: Moon,
    selectedClass: "bg-slate-700 text-white ring-slate-700",
    idleClass: "bg-white text-slate-700 ring-slate-200 hover:bg-slate-50",
  },
  {
    value: "active_peak",
    label: "Active Peak",
    icon: Zap,
    selectedClass: "bg-rose-600 text-white ring-rose-600",
    idleClass: "bg-amber-50 text-rose-700 ring-amber-300 hover:bg-amber-100",
  },
];

const WINDOW_LABEL: Record<UsageWindow, string> = {
  solar_daytime: "Solar Daytime",
  off_peak: "Off-Peak",
  active_peak: "Active Peak",
};

const round2 = (n: number) => Math.round(n * 100) / 100;

interface ApplianceSimulatorProps {
  bill: BillData;
  appliances: ApplianceConfig[];
  batteryAllocation: number;
  /** Extra monthly peak kWh shaved by the battery, from the simulation result. */
  batteryPeakOffsetKwh: number;
  onBatteryAllocationChange: (percent: number) => void;
  onApplianceChange: (id: string, patch: Partial<ApplianceConfig>) => void;
}

export default function ApplianceSimulator({
  bill,
  appliances,
  batteryAllocation,
  batteryPeakOffsetKwh,
  onBatteryAllocationChange,
  onApplianceChange,
}: ApplianceSimulatorProps) {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6" aria-labelledby="appliances-title">
      <h2 id="appliances-title" className="flex items-center gap-2 text-lg font-bold text-slate-900">
        <Plug className="h-5 w-5 text-slate-500" aria-hidden />
        Load-Shifting Simulator
      </h2>
      <p className="mt-0.5 text-sm text-slate-600">
        Move heavy loads out of the evening peak, trim hours, and watch the bill respond.
      </p>

      {bill.batteryCapacityKwh > 0 ? (
        <BatteryAllocationSlider
          capacityKwh={bill.batteryCapacityKwh}
          value={batteryAllocation}
          offsetKwh={batteryPeakOffsetKwh}
          onChange={onBatteryAllocationChange}
        />
      ) : null}

      <ul className="mt-5 grid gap-4 xl:grid-cols-2">
        {appliances.map((a) => (
          <li key={a.id}>
            <ApplianceCard appliance={a} onChange={(patch) => onApplianceChange(a.id, patch)} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function BatteryAllocationSlider({
  capacityKwh,
  value,
  offsetKwh,
  onChange,
}: {
  capacityKwh: number;
  value: number;
  offsetKwh: number;
  onChange: (percent: number) => void;
}) {
  const belowBaseline = value <= BASELINE_BATTERY_SHARE;
  return (
    <div className="mt-4 rounded-xl bg-emerald-50 p-4 ring-1 ring-emerald-200">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label htmlFor="battery-allocation" className="flex items-center gap-2 text-sm font-bold text-emerald-900">
          <BatteryCharging className="h-5 w-5" aria-hidden />
          Battery Evening Peak Allocation ({formatDecimal(capacityKwh)} kWh battery)
        </label>
        <span className="text-2xl font-bold text-emerald-900">{value}%</span>
      </div>
      <input
        id="battery-allocation"
        type="range"
        min={0}
        max={100}
        step={5}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="mt-3 w-full accent-emerald-600"
        aria-valuetext={`${value}% of battery reserved for evening peak`}
      />
      <div className="mt-1 flex justify-between text-[11px] font-medium text-emerald-800/80">
        <span>0%</span>
        <span>{BASELINE_BATTERY_SHARE}% already in your bill</span>
        <span>100%</span>
      </div>
      <p className="mt-2 text-sm text-emerald-900">
        {belowBaseline ? (
          <>No extra shaving: your bill already reflects about {BASELINE_BATTERY_SHARE}% evening battery use.</>
        ) : (
          <>
            Est. <strong>{formatDecimal(offsetKwh)} kWh/month</strong> of extra peak shaved (above the {BASELINE_BATTERY_SHARE}% baseline,
            85% efficiency).
          </>
        )}
      </p>
    </div>
  );
}

function ApplianceCard({
  appliance: a,
  onChange,
}: {
  appliance: ApplianceConfig;
  onChange: (patch: Partial<ApplianceConfig>) => void;
}) {
  const Icon = ICONS[a.icon] ?? Plug;
  const monthlyKwh = a.currentKw * a.simulatedHoursPerDay * a.daysPerMonth;
  const baselineKwh = a.currentKw * a.baselineHoursPerDay * a.daysPerMonth;
  const inPeak = a.simulatedWindow === "active_peak";
  const shifted = a.simulatedWindow !== a.baselineWindow;
  const hoursChanged = a.simulatedHoursPerDay !== a.baselineHoursPerDay;

  const setKw = (kw: number) => onChange({ currentKw: round2(Math.min(a.maxKw, Math.max(a.minKw, kw))) });

  return (
    <article
      className={`h-full rounded-xl border bg-white p-4 ${
        inPeak ? "border-amber-300 shadow-[inset_4px_0_0_0_var(--color-rose-500)]" : "border-slate-200"
      }`}
    >
      <header className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <span
            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
              inPeak ? "bg-rose-100 text-rose-700" : "bg-slate-100 text-slate-700"
            }`}
          >
            <Icon className="h-5 w-5" aria-hidden />
          </span>
          <h3 className="text-sm font-bold leading-tight text-slate-900">{a.name}</h3>
        </div>
        <span className="shrink-0 rounded-md bg-slate-900 px-2 py-1 text-xs font-bold tabular-nums text-white">
          {formatDecimal(monthlyKwh)} kWh/mo
        </span>
      </header>

      <p className="mt-2 text-xs tabular-nums text-slate-500">
        {formatDecimal(a.currentKw)} kW × {formatDecimal(a.simulatedHoursPerDay)} h/day × {a.daysPerMonth} days
        {hoursChanged ? <> · was {formatDecimal(baselineKwh)} kWh</> : null}
      </p>

      <div className="mt-3 grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-3">
        <span className="text-xs font-semibold uppercase tracking-wide text-slate-600">Power</span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            aria-label={`Decrease ${a.name} power`}
            onClick={() => setKw(a.currentKw - KW_STEP)}
            disabled={a.currentKw <= a.minKw}
            className="flex h-8 w-8 items-center justify-center rounded-md border border-slate-300 text-slate-700 hover:bg-slate-50 disabled:opacity-40"
          >
            <Minus className="h-4 w-4" aria-hidden />
          </button>
          <input
            type="number"
            aria-label={`${a.name} power in kW`}
            min={a.minKw}
            max={a.maxKw}
            step={KW_STEP}
            value={a.currentKw}
            onChange={(e) => {
              const n = e.target.valueAsNumber;
              if (Number.isFinite(n)) setKw(n);
            }}
            className="w-20 rounded-md border border-slate-300 px-2 py-1 text-center text-sm font-semibold tabular-nums text-slate-900"
          />
          <button
            type="button"
            aria-label={`Increase ${a.name} power`}
            onClick={() => setKw(a.currentKw + KW_STEP)}
            disabled={a.currentKw >= a.maxKw}
            className="flex h-8 w-8 items-center justify-center rounded-md border border-slate-300 text-slate-700 hover:bg-slate-50 disabled:opacity-40"
          >
            <Plus className="h-4 w-4" aria-hidden />
          </button>
          <span className="text-xs text-slate-500">kW</span>
        </div>

        <label htmlFor={`${a.id}-hours`} className="text-xs font-semibold uppercase tracking-wide text-slate-600">
          Hours
        </label>
        <div className="flex items-center gap-2">
          <input
            id={`${a.id}-hours`}
            type="range"
            min={a.minHours}
            max={a.maxHours}
            step={0.25}
            value={a.simulatedHoursPerDay}
            onChange={(e) => onChange({ simulatedHoursPerDay: Number(e.target.value) })}
            className="w-full accent-emerald-600"
          />
          <span className="w-16 shrink-0 text-right text-sm font-semibold tabular-nums text-slate-900">
            {formatDecimal(a.simulatedHoursPerDay)} h
          </span>
        </div>
      </div>

      <div role="radiogroup" aria-label={`${a.name} usage window`} className="mt-3 flex flex-wrap gap-1.5">
        {WINDOW_OPTIONS.map((w) => {
          const selected = w.value === a.simulatedWindow;
          const WIcon = w.icon;
          return (
            <button
              key={w.value}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => onChange({ simulatedWindow: w.value })}
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold ring-1 transition-colors ${
                selected ? w.selectedClass : w.idleClass
              }`}
            >
              <WIcon className="h-3.5 w-3.5" aria-hidden />
              {w.label}
            </button>
          );
        })}
      </div>

      {shifted ? (
        <p className={`mt-2 text-xs font-medium ${inPeak ? "text-rose-700" : "text-emerald-700"}`}>
          Shifted from {WINDOW_LABEL[a.baselineWindow]} → {WINDOW_LABEL[a.simulatedWindow]}
        </p>
      ) : null}
    </article>
  );
}
