"use client";

import {
  AirVent,
  BatteryCharging,
  Droplets,
  Fan,
  Flame,
  Microwave,
  Minus,
  Moon,
  Plug,
  Plus,
  Refrigerator,
  Shirt,
  Snowflake,
  Sun,
  Trash2,
  WashingMachine,
  Zap,
  type LucideIcon,
} from "lucide-react";
import {
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type Ref,
} from "react";
import { flushSync } from "react-dom";
import SegmentedControl, { type SegmentOption } from "@/components/ui/SegmentedControl";
import {
  APPLIANCE_PRESETS,
  CUSTOM_DEFAULT_HOURS,
  CUSTOM_DEFAULT_KW,
  CUSTOM_DEFAULT_WINDOW,
  MAX_HOURS_PER_DAY,
  createApplianceFromPreset,
  createCustomAppliance,
  type CustomApplianceInput,
} from "@/data/appliancePresets";
import { formatDecimal } from "@/lib/format";
import type { ApplianceConfig, AppliancePreset, BillData, UsageWindow } from "@/types/bijli";

/** Share of battery capacity the engine treats as already reflected in the bill. */
const BASELINE_BATTERY_SHARE = 30;
const KW_STEP = 0.05;
const HOURS_STEP = 0.25;
const THUMB_W = 22;
const CUSTOM_NAME_MAX = 40;
/** kW is stored to 2 decimals, so anything smaller would round to 0. */
const CUSTOM_MIN_KW = 0.01;

/** lucide icon per `icon` name on appliances and presets; unknown names fall back to Plug. */
const ICONS: Record<string, LucideIcon> = {
  AirVent,
  Droplets,
  Shirt,
  WashingMachine,
  Flame,
  Refrigerator,
  Microwave,
  Fan,
  Snowflake,
  Plug,
};

const WINDOW_OPTIONS: readonly SegmentOption<UsageWindow>[] = [
  { value: "solar_daytime", label: "Solar Daytime", shortLabel: "Solar", icon: Sun, tone: "lit" },
  { value: "off_peak", label: "Off-Peak", icon: Moon, tone: "neutral" },
  { value: "active_peak", label: "Active Peak", shortLabel: "Peak", icon: Zap, tone: "hot", idleClassName: "!text-peak-soft" },
];

const WINDOW_LABEL: Record<UsageWindow, string> = {
  solar_daytime: "Solar Daytime",
  off_peak: "Off-Peak",
  active_peak: "Active Peak",
};

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * A held Enter key auto-repeats clicks. After a remove, focus lands on the next card's remove
 * button, so a long press would delete card after card; only the first keydown may click.
 */
const ignoreRepeatedEnter = (e: ReactKeyboardEvent<HTMLButtonElement>) => {
  if (e.repeat && e.key === "Enter") e.preventDefault();
};

/** CSS custom properties for the slider track fill. */
function sliderStyle(value: number, min: number, max: number, fill: string): CSSProperties {
  const pct = max > min ? ((value - min) / (max - min)) * 100 : 0;
  return { "--pct": `${pct}%`, "--fill": fill } as CSSProperties;
}

interface ApplianceSimulatorProps {
  bill: BillData;
  appliances: ApplianceConfig[];
  batteryAllocation: number;
  /** Extra monthly peak kWh shaved by the battery, from the simulation result. */
  batteryPeakOffsetKwh: number;
  onBatteryAllocationChange: (percent: number) => void;
  onApplianceChange: (id: string, patch: Partial<ApplianceConfig>) => void;
  /** Append a new appliance. It starts with baseline = simulated, so adding alone never moves the bill. */
  onAddAppliance: (appliance: ApplianceConfig) => void;
  onRemoveAppliance: (id: string) => void;
}

export default function ApplianceSimulator({
  bill,
  appliances,
  batteryAllocation,
  batteryPeakOffsetKwh,
  onBatteryAllocationChange,
  onApplianceChange,
  onAddAppliance,
  onRemoveAppliance,
}: ApplianceSimulatorProps) {
  const panelId = useId();
  const [adding, setAdding] = useState(false);
  const headerToggleRef = useRef<HTMLButtonElement>(null);
  const emptyToggleRef = useRef<HTMLButtonElement>(null);
  const openerRef = useRef<HTMLButtonElement | null>(null);
  const listRef = useRef<HTMLUListElement>(null);

  const toggleAdding = (opener: HTMLButtonElement) => {
    if (adding) {
      opener.focus(); // Safari doesn't focus buttons on click; keep focus off the closing panel.
      setAdding(false);
      return;
    }
    openerRef.current = opener;
    setAdding(true);
  };

  // Done / Escape: focus goes back to the Add button that opened the panel (header one if that is gone).
  const closeAdding = () => {
    const opener = openerRef.current;
    (opener?.isConnected ? opener : headerToggleRef.current)?.focus();
    setAdding(false);
  };

  // The focused remove button unmounts with its card: move focus to the card that takes its
  // place, the previous one if it was last, or the empty-state Add button.
  const removeAppliance = (id: string) => {
    const index = appliances.findIndex((a) => a.id === id);
    flushSync(() => onRemoveAppliance(id));
    const list = listRef.current;
    const buttons = list ? Array.from(list.querySelectorAll<HTMLButtonElement>("[data-remove-button]")) : [];
    const next = buttons[Math.min(index, buttons.length - 1)] ?? emptyToggleRef.current ?? headerToggleRef.current;
    next?.focus();
  };

  return (
    <section className="panel p-5 sm:p-6" aria-labelledby="appliances-title">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
        <div className="flex min-w-56 flex-1 items-start gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#1C242C] text-[#22C55E] ring-1 ring-white/[0.07]">
            <Plug className="h-4 w-4" strokeWidth={1.75} aria-hidden />
          </span>
          <div>
            <h2 id="appliances-title" className="text-[18px] font-semibold text-ink">
              Load-Shifting Simulator
            </h2>
            <p className="mt-0.5 text-[13px] text-muted">
              Move heavy loads out of the evening peak, trim hours, and watch the bill respond.
            </p>
          </div>
        </div>
        <AddApplianceToggle ref={headerToggleRef} open={adding} panelId={panelId} onToggle={toggleAdding} />
      </div>

      {/* Fixed slot: the panel keeps its state (and focus) when the list empties or fills. */}
      {adding ? (
        <AddAppliancePanel id={panelId} appliances={appliances} onAdd={onAddAppliance} onClose={closeAdding} />
      ) : null}

      {bill.batteryCapacityKwh > 0 ? (
        <BatteryAllocationSlider
          capacityKwh={bill.batteryCapacityKwh}
          value={batteryAllocation}
          offsetKwh={batteryPeakOffsetKwh}
          onChange={onBatteryAllocationChange}
        />
      ) : null}

      {appliances.length === 0 ? (
        <div className="well mt-5 flex flex-wrap items-center justify-between gap-4 p-4">
          {/* basis (not min-width) so the text can still shrink inside a 320px screen's well */}
          <div className="flex min-w-0 flex-[1_1_14rem] items-start gap-3">
            <Plug className="mt-0.5 h-5 w-5 shrink-0 text-muted" strokeWidth={1.5} aria-hidden />
            <p className="text-[13px] text-muted">
              <span className="block text-[15px] font-medium text-ink">No appliances in the simulation yet.</span>
              Add the ones you have to start planning.
            </p>
          </div>
          <AddApplianceToggle ref={emptyToggleRef} open={adding} panelId={panelId} onToggle={toggleAdding} />
        </div>
      ) : (
        <ul ref={listRef} className="mt-5 grid gap-4 xl:grid-cols-2">
          {appliances.map((a) => (
            <li key={a.id}>
              <ApplianceCard
                appliance={a}
                onChange={(patch) => onApplianceChange(a.id, patch)}
                onRemove={() => removeAppliance(a.id)}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Disclosure button for the Add Appliance panel; looks pressed while the panel is open. */
function AddApplianceToggle({
  ref,
  open,
  panelId,
  onToggle,
}: {
  ref?: Ref<HTMLButtonElement>;
  open: boolean;
  panelId: string;
  onToggle: (opener: HTMLButtonElement) => void;
}) {
  return (
    <button
      ref={ref}
      type="button"
      aria-expanded={open}
      aria-controls={open ? panelId : undefined}
      onClick={(e) => onToggle(e.currentTarget)}
      className="btn btn-outline-lit shrink-0 aria-expanded:bg-well aria-expanded:text-white aria-expanded:shadow-[var(--shadow-pressed)]"
    >
      <Plus className="h-4 w-4" strokeWidth={1.75} aria-hidden />
      Add Appliance
    </button>
  );
}

interface AddedNotice {
  /** Bumped on every add so a repeated name is still re-announced. */
  seq: number;
  name: string;
}

function AddAppliancePanel({
  id,
  appliances,
  onAdd,
  onClose,
}: {
  id: string;
  appliances: ApplianceConfig[];
  onAdd: (appliance: ApplianceConfig) => void;
  onClose: () => void;
}) {
  const titleId = useId();
  const firstPresetRef = useRef<HTMLButtonElement>(null);
  const [notice, setNotice] = useState<AddedNotice | null>(null);

  // Mounted only while open, so this runs each time the panel opens.
  useEffect(() => {
    firstPresetRef.current?.focus();
  }, []);

  const add = (appliance: ApplianceConfig) => {
    onAdd(appliance);
    setNotice((prev) => ({ seq: (prev?.seq ?? 0) + 1, name: appliance.name }));
  };

  const handleKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "Escape" || e.nativeEvent.isComposing) return;
    e.stopPropagation();
    onClose();
  };

  return (
    <div id={id} role="region" aria-labelledby={titleId} onKeyDown={handleKeyDown} className="well mt-4 rounded-2xl p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-48 flex-1">
          <h3 id={titleId} className="text-[15px] font-semibold text-ink">
            Add appliances
          </h3>
          <p className="mt-0.5 text-[13px] text-muted">
            Adding one never changes the bill by itself; savings come from shifting its window or trimming its hours.
          </p>
        </div>
        <button type="button" onClick={onClose} className="btn btn-quiet shrink-0">
          Done
        </button>
      </div>

      <h4 className="eyebrow mt-4">Presets</h4>
      <div className="@container mt-2">
        <ul className="grid grid-cols-1 gap-2.5 @[28rem]:grid-cols-2 @[38rem]:grid-cols-3">
          {APPLIANCE_PRESETS.map((preset, i) => (
            <li key={preset.key}>
              <PresetButton
                ref={i === 0 ? firstPresetRef : undefined}
                preset={preset}
                onClick={() => add(createApplianceFromPreset(preset.key, appliances))}
              />
            </li>
          ))}
        </ul>
      </div>

      <p role="status" aria-live="polite" aria-atomic="true" className="mt-3 min-h-5 text-[13px] text-muted">
        {notice ? (
          <span key={notice.seq}>
            Added <span className="font-semibold text-ink">{notice.name}</span>
          </span>
        ) : null}
      </p>

      <CustomApplianceForm appliances={appliances} onAdd={add} />
    </div>
  );
}

function PresetButton({
  ref,
  preset,
  onClick,
}: {
  ref?: Ref<HTMLButtonElement>;
  preset: AppliancePreset;
  onClick: () => void;
}) {
  const Icon = ICONS[preset.icon] ?? Plug;
  return (
    <button
      ref={ref}
      type="button"
      onClick={onClick}
      className="flex min-h-11 w-full cursor-pointer items-center gap-3 rounded-2xl border border-white/[0.06] bg-[#1B232B] px-3.5 py-2.5 text-left transition-all hover:border-[#22C55E]/40 hover:bg-[#222B35]"
    >
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#242E38] text-slate-300">
        <Icon className="h-4 w-4" strokeWidth={1.6} aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[13px] font-semibold leading-snug text-ink">
          <span className="sr-only">Add </span>
          {preset.name}
        </span>
        <span className="num mt-0.5 block text-[11px] font-medium text-muted">
          {formatDecimal(preset.defaultKw)} kW · {formatDecimal(preset.defaultHours)} h/day
        </span>
      </span>
      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#1DB954]/15 text-[#4ADE80]">
        <Plus className="h-3.5 w-3.5" strokeWidth={2} aria-hidden />
      </span>
    </button>
  );
}

/* ------------------------------------------------------------------ */
/* Custom appliance form                                               */
/* ------------------------------------------------------------------ */

/** Raw form values; numbers stay strings so the user can clear or half-type them. */
interface CustomDraft {
  name: string;
  kw: string;
  hours: string;
  window: UsageWindow;
}

type CustomErrors = Partial<Record<"name" | "kw" | "hours", string>>;

const EMPTY_CUSTOM_DRAFT: CustomDraft = {
  name: "",
  kw: String(CUSTOM_DEFAULT_KW),
  hours: String(CUSTOM_DEFAULT_HOURS),
  window: CUSTOM_DEFAULT_WINDOW,
};

/** Blank → NaN (plain `Number("")` would be 0). */
const parseDecimal = (raw: string): number => (raw.trim() === "" ? Number.NaN : Number(raw));

function validateCustomDraft(draft: CustomDraft): { input: CustomApplianceInput | null; errors: CustomErrors } {
  const errors: CustomErrors = {};
  const name = draft.name.trim();
  const kw = parseDecimal(draft.kw);
  const hours = parseDecimal(draft.hours);

  if (!name) errors.name = "Enter a name for the appliance.";

  if (!Number.isFinite(kw)) errors.kw = "Enter the power in kW.";
  else if (kw <= 0) errors.kw = "Power must be more than 0 kW.";
  else if (kw < CUSTOM_MIN_KW) errors.kw = `Use at least ${CUSTOM_MIN_KW} kW.`;

  if (!Number.isFinite(hours)) errors.hours = `Enter the hours per day (0–${MAX_HOURS_PER_DAY}).`;
  else if (hours < 0 || hours > MAX_HOURS_PER_DAY) errors.hours = `Hours must be between 0 and ${MAX_HOURS_PER_DAY}.`;

  const valid = !errors.name && !errors.kw && !errors.hours;
  return { input: valid ? { name, kw, hours, window: draft.window } : null, errors };
}

function CustomApplianceForm({
  appliances,
  onAdd,
}: {
  appliances: ApplianceConfig[];
  onAdd: (appliance: ApplianceConfig) => void;
}) {
  const uid = useId();
  const [draft, setDraft] = useState<CustomDraft>(EMPTY_CUSTOM_DRAFT);
  const [attempted, setAttempted] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);
  const kwRef = useRef<HTMLInputElement>(null);
  const hoursRef = useRef<HTMLInputElement>(null);

  // Messages appear after the first submit attempt, then track the fields live.
  const errors: CustomErrors = attempted ? validateCustomDraft(draft).errors : {};

  const update = <K extends keyof CustomDraft>(key: K, value: CustomDraft[K]) =>
    setDraft((prev) => ({ ...prev, [key]: value }));

  const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const result = validateCustomDraft(draft);
    if (!result.input) {
      // Render the messages first so the focused field is announced with its error.
      flushSync(() => setAttempted(true));
      const firstInvalid = result.errors.name ? nameRef : result.errors.kw ? kwRef : hoursRef;
      firstInvalid.current?.focus();
      return;
    }
    onAdd(createCustomAppliance(result.input, appliances));
    setDraft(EMPTY_CUSTOM_DRAFT);
    setAttempted(false);
  };

  return (
    <form
      noValidate
      onSubmit={handleSubmit}
      aria-labelledby={`${uid}-title`}
      className="@container mt-4 border-t border-hairline pt-4"
    >
      <h4 id={`${uid}-title`} className="eyebrow">
        Custom appliance
      </h4>
      <p className="mt-0.5 text-[13px] text-muted">Not in the list? Use the rating from its label or manual.</p>

      <div className="mt-3 grid grid-cols-2 gap-3 @[26rem]:grid-cols-[minmax(0,1fr)_8rem_8rem]">
        <DraftField
          id={`${uid}-name`}
          inputRef={nameRef}
          label="Name"
          type="text"
          value={draft.name}
          onValueChange={(v) => update("name", v)}
          error={errors.name}
          required
          maxLength={CUSTOM_NAME_MAX}
          placeholder="e.g. Deep well pump"
          className="col-span-2 @[26rem]:col-span-1"
        />
        <DraftField
          id={`${uid}-kw`}
          inputRef={kwRef}
          label="Power"
          type="number"
          value={draft.kw}
          onValueChange={(v) => update("kw", v)}
          error={errors.kw}
          required
          min={KW_STEP}
          step={KW_STEP}
          suffix="kW"
        />
        <DraftField
          id={`${uid}-hours`}
          inputRef={hoursRef}
          label="Hours per day"
          type="number"
          value={draft.hours}
          onValueChange={(v) => update("hours", v)}
          error={errors.hours}
          required
          min={0}
          max={MAX_HOURS_PER_DAY}
          step={HOURS_STEP}
          suffix="h"
        />
      </div>

      <p aria-hidden className="eyebrow mt-3">
        Usage window
      </p>
      <div className="@container mt-1.5">
        <SegmentedControl
          ariaLabel="Usage window"
          options={WINDOW_OPTIONS}
          value={draft.window}
          onValueChange={(w) => update("window", w)}
          fullWidth
          dense
        />
      </div>

      <div className="mt-4 flex justify-end">
        <button type="submit" className="btn btn-lit w-full @[26rem]:w-auto">
          <Plus className="h-4 w-4" strokeWidth={1.75} aria-hidden />
          Add custom appliance
        </button>
      </div>
    </form>
  );
}

/** Labelled input in a `.field` well, with an inline error under it. */
function DraftField({
  id,
  inputRef,
  label,
  type,
  value,
  onValueChange,
  error,
  suffix,
  className = "",
  required,
  maxLength,
  placeholder,
  min,
  max,
  step,
}: {
  id: string;
  inputRef: Ref<HTMLInputElement>;
  label: string;
  type: "text" | "number";
  value: string;
  onValueChange: (value: string) => void;
  error?: string;
  suffix?: string;
  className?: string;
  required?: boolean;
  maxLength?: number;
  placeholder?: string;
  min?: number;
  max?: number;
  step?: number;
}) {
  const errorId = `${id}-error`;
  const isNumber = type === "number";
  return (
    <div className={`min-w-0 ${className}`}>
      <label htmlFor={id} className="eyebrow block">
        {label}
      </label>
      <div className="field mt-1.5">
        <input
          ref={inputRef}
          id={id}
          type={type}
          inputMode={isNumber ? "decimal" : undefined}
          autoComplete="off"
          value={value}
          onChange={(e) => onValueChange(e.target.value)}
          required={required}
          maxLength={maxLength}
          placeholder={placeholder}
          min={min}
          max={max}
          step={step}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          className={`w-full min-w-0 bg-transparent px-3.5 text-[15px] text-ink placeholder:text-muted/60 ${isNumber ? "num font-medium" : ""}`}
        />
        {suffix ? <span className="shrink-0 pr-3.5 text-[11px] font-semibold tracking-wide text-muted">{suffix}</span> : null}
      </div>
      {error ? (
        <p id={errorId} className="mt-1 text-[13px] text-hot-soft">
          {error}
        </p>
      ) : null}
    </div>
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
  // Notch sits where the thumb centre lands at 30%.
  const notchLeft = `calc(${BASELINE_BATTERY_SHARE}% + ${THUMB_W / 2 - (THUMB_W * BASELINE_BATTERY_SHARE) / 100}px)`;

  return (
    <div className="mt-4 rounded-2xl border border-[#22C55E]/25 bg-gradient-to-br from-[#14261E] via-[#141D1A] to-[#141A20] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label htmlFor="battery-allocation" className="flex items-center gap-2.5 text-[13px] font-semibold text-ink">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#22C55E]/15 text-[#4ADE80]">
            <BatteryCharging className="h-4 w-4" strokeWidth={1.75} aria-hidden />
          </span>
          <span>
            Battery Evening Peak Allocation{" "}
            <span className="num font-medium text-muted">({formatDecimal(capacityKwh)} kWh battery)</span>
          </span>
        </label>
        <span className="num text-[24px] font-semibold leading-none text-lit-soft">{value}%</span>
      </div>

      <div className="relative mt-1.5">
        <input
          id="battery-allocation"
          type="range"
          min={0}
          max={100}
          step={5}
          value={value}
          onChange={(e) => onChange(Number(e.target.value))}
          className="slider"
          style={sliderStyle(value, 0, 100, "var(--emerald)")}
          aria-valuetext={`${value}% of battery reserved for evening peak`}
        />
        {/* fixed notch: the share already reflected in the bill */}
        <span
          aria-hidden
          className="pointer-events-none absolute top-[6px] h-[32px] w-[2px] -translate-x-1/2 rounded-full bg-muted/70"
          style={{ left: notchLeft }}
        />
      </div>
      <div className="num relative h-4 text-[11px] text-muted">
        <span className="absolute left-0">0%</span>
        <span className="absolute -translate-x-1/2 whitespace-nowrap font-sans" style={{ left: notchLeft }}>
          {BASELINE_BATTERY_SHARE}% already in your bill
        </span>
        <span className="absolute right-0">100%</span>
      </div>

      <p className="mt-3 text-[13px] text-slate-300">
        {belowBaseline ? (
          <>No extra shaving: your bill already reflects about {BASELINE_BATTERY_SHARE}% evening battery use.</>
        ) : (
          <>
            Est. <strong className="num font-semibold text-[#4ADE80]">{formatDecimal(offsetKwh)} kWh/month</strong> of extra peak shaved (above the{" "}
            {BASELINE_BATTERY_SHARE}% baseline, 85% efficiency).
          </>
        )}
      </p>
    </div>
  );
}

function ApplianceCard({
  appliance: a,
  onChange,
  onRemove,
}: {
  appliance: ApplianceConfig;
  onChange: (patch: Partial<ApplianceConfig>) => void;
  onRemove: () => void;
}) {
  const Icon = ICONS[a.icon] ?? Plug;
  const monthlyKwh = a.currentKw * a.simulatedHoursPerDay * a.daysPerMonth;
  const baselineKwh = a.currentKw * a.baselineHoursPerDay * a.daysPerMonth;
  const inPeak = a.simulatedWindow === "active_peak";
  const inSolar = a.simulatedWindow === "solar_daytime";
  const shifted = a.simulatedWindow !== a.baselineWindow;
  const poweredDown = shifted && !inPeak;
  const hoursChanged = a.simulatedHoursPerDay !== a.baselineHoursPerDay;

  const setKw = (kw: number) => onChange({ currentKw: round2(Math.min(a.maxKw, Math.max(a.minKw, kw))) });

  const surface = inPeak
    ? "bg-[#192129] border border-[#FB7185]/35 shadow-[inset_3px_0_0_0_#FB7185]"
    : poweredDown
      ? "bg-[#12181E] border border-[#22C55E]/25"
      : inSolar
        ? "bg-[#192129] border border-[#22C55E]/25"
        : "bg-[#192129] border border-white/[0.07]";

  const iconTone = inPeak
    ? "bg-[#FB7185]/15 text-[#FB7185] ring-1 ring-[#FB7185]/30"
    : inSolar
      ? "bg-[#22C55E]/15 text-[#4ADE80] ring-1 ring-[#22C55E]/30"
      : "bg-[#242E38] text-slate-300 ring-1 ring-white/[0.06]";

  return (
    <article
      className={`@container h-full rounded-2xl p-4 transition-[border-color,box-shadow,background-color] duration-200 ease-machine ${surface}`}
    >
      {/* Remove stays top-right. Narrow cards (phones, the 2-column xl grid) drop the kWh badge
          under the name so the name keeps a readable width; wider cards put it beside the button. */}
      <header className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-1.5 @[26rem]:grid-cols-[minmax(0,1fr)_auto_auto]">
        {/* min-height matches the remove button so a one-line name stays centred with it */}
        <div className="col-start-1 row-start-1 flex min-h-11 min-w-0 items-center gap-2.5 lg:min-h-9">
          <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${iconTone}`}>
            <Icon className="h-4 w-4" strokeWidth={1.6} aria-hidden />
          </span>
          <h3 className="text-[15px] font-semibold leading-tight text-ink wrap-anywhere">{a.name}</h3>
        </div>
        <span className="num col-start-1 row-start-2 justify-self-start whitespace-nowrap rounded-full border border-white/[0.08] bg-[#0F1419] px-2.5 py-1 text-[12px] font-medium text-ink @[26rem]:col-start-2 @[26rem]:row-start-1 @[26rem]:self-center">
          {formatDecimal(monthlyKwh)} <span className="text-[11px] text-muted">kWh/mo</span>
        </span>
        <button
          type="button"
          data-remove-button
          aria-label={`Remove ${a.name}`}
          onClick={onRemove}
          onKeyDown={ignoreRepeatedEnter}
          className="btn btn-quiet col-start-2 row-start-1 w-11 px-0 hover:text-hot-soft focus-visible:text-hot-soft lg:w-9 @[26rem]:col-start-3"
        >
          <Trash2 className="h-4 w-4" strokeWidth={1.5} aria-hidden />
        </button>
      </header>

      <p className="num mt-2 text-[11px] text-muted">
        {formatDecimal(a.currentKw)} kW × {formatDecimal(a.simulatedHoursPerDay)} h/day × {a.daysPerMonth} days
        {hoursChanged ? <> · was {formatDecimal(baselineKwh)} kWh</> : null}
      </p>

      {/* Label beside its control on normal cards; stacked on very narrow ones (320px phones). */}
      <div className="mt-3 grid grid-cols-1 items-center gap-x-3 gap-y-1.5 @[16rem]:grid-cols-[auto_1fr] @[16rem]:gap-y-2">
        <span className="eyebrow">Power</span>
        <div className="flex items-center gap-2">
          <div className="stepper">
            <button
              type="button"
              className="stepper-btn"
              aria-label={`Decrease ${a.name} power`}
              onClick={() => setKw(a.currentKw - KW_STEP)}
              disabled={a.currentKw <= a.minKw}
            >
              <Minus className="h-4 w-4" strokeWidth={1.5} aria-hidden />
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
              className="num w-16 bg-transparent text-center text-[15px] font-medium text-ink focus-visible:outline-offset-[-2px]"
            />
            <button
              type="button"
              className="stepper-btn"
              aria-label={`Increase ${a.name} power`}
              onClick={() => setKw(a.currentKw + KW_STEP)}
              disabled={a.currentKw >= a.maxKw}
            >
              <Plus className="h-4 w-4" strokeWidth={1.5} aria-hidden />
            </button>
          </div>
          <span className="text-[11px] font-semibold tracking-wide text-muted">kW</span>
        </div>

        <label htmlFor={`${a.id}-hours`} className="eyebrow">
          Hours
        </label>
        <div className="flex items-center gap-3">
          <input
            id={`${a.id}-hours`}
            type="range"
            min={a.minHours}
            max={a.maxHours}
            step={HOURS_STEP}
            value={a.simulatedHoursPerDay}
            onChange={(e) => onChange({ simulatedHoursPerDay: Number(e.target.value) })}
            className="slider min-w-0"
            style={sliderStyle(a.simulatedHoursPerDay, a.minHours, a.maxHours, inSolar ? "#22c55e" : inPeak ? "#fb7185" : "#64748b")}
          />
          <span className="num w-14 shrink-0 text-right text-[13px] font-medium text-ink">
            {formatDecimal(a.simulatedHoursPerDay)} h
          </span>
        </div>
      </div>

      <div className="@container mt-2.5">
        <SegmentedControl
          ariaLabel={`${a.name} usage window`}
          options={WINDOW_OPTIONS}
          value={a.simulatedWindow}
          onValueChange={(simulatedWindow) => onChange({ simulatedWindow })}
          fullWidth
          dense
        />
      </div>

      {shifted ? (
        <p className={`mt-2.5 text-[13px] font-medium ${inPeak ? "text-hot-soft" : "text-lit-soft"}`}>
          Shifted from {WINDOW_LABEL[a.baselineWindow]} → {WINDOW_LABEL[a.simulatedWindow]}
        </p>
      ) : null}
    </article>
  );
}
