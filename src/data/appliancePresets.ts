/**
 * Appliance catalog + helpers for dynamic appliances.
 *
 * Shared by the manual simulator (Add Appliance), the Usage Intake Bot and the
 * action-plan generator, so ids, names and "kind" detection stay consistent.
 *
 * Invariant: creating an appliance (preset, custom or clone) sets baseline = simulated,
 * so ADDING an appliance never changes the simulated bill by itself. Only shifting
 * windows or trimming hours afterwards creates savings. Removing an appliance drops
 * its contribution entirely (including any planned shift).
 */

import { DEFAULT_APPLIANCES } from "@/data/appliances";
import type { ApplianceConfig, AppliancePreset, AppliancePresetKey, UsageWindow } from "@/types/bijli";

export const DAYS_PER_MONTH = 30;
export const MAX_HOURS_PER_DAY = 24;
/** Sensible default for a custom appliance when the user gives no kW. */
export const CUSTOM_DEFAULT_KW = 0.5;
export const CUSTOM_DEFAULT_HOURS = 1;
export const CUSTOM_DEFAULT_WINDOW: UsageWindow = "off_peak";
/** Separator between a base id and its instance number: "ac_inverter__2". */
const INSTANCE_SEPARATOR = "__";

/** Menu order: the eight core presets first, then extras. */
export const APPLIANCE_PRESETS: readonly AppliancePreset[] = [
  {
    key: "ac_inverter",
    name: "1.5-Ton Inverter AC",
    shortLabel: "AC",
    icon: "AirVent",
    defaultKw: 1.4,
    minKw: 0.9,
    maxKw: 1.8,
    defaultHours: 3,
    minHours: 0,
    maxHours: 12,
    defaultWindow: "active_peak",
    keywords: ["ac", "air conditioner", "airconditioner", "aircon", "inverter ac", "split ac"],
  },
  {
    key: "water_motor",
    name: "1 HP Water Motor",
    shortLabel: "Motor",
    icon: "Droplets",
    defaultKw: 0.75,
    minKw: 0.5,
    maxKw: 1.1,
    defaultHours: 1,
    minHours: 0,
    maxHours: 3,
    defaultWindow: "active_peak",
    keywords: ["water motor", "motor", "water pump", "pump", "paani ki motor", "pani ki motor", "tanki motor", "donkey pump"],
  },
  {
    key: "electric_iron",
    name: "Electric Iron",
    shortLabel: "Iron",
    icon: "Shirt",
    defaultKw: 1.2,
    minKw: 1.0,
    maxKw: 1.5,
    defaultHours: 0.75,
    minHours: 0,
    maxHours: 2,
    defaultWindow: "active_peak",
    keywords: ["electric iron", "iron", "istri", "istari", "ironing", "press"],
  },
  {
    key: "washing_machine",
    name: "Washing Machine",
    shortLabel: "Washer",
    icon: "WashingMachine",
    defaultKw: 0.5,
    minKw: 0.35,
    maxKw: 0.8,
    defaultHours: 0.5,
    minHours: 0,
    maxHours: 2,
    defaultWindow: "active_peak",
    keywords: ["washing machine", "washer", "washing", "laundry"],
  },
  {
    key: "electric_geyser",
    name: "Electric Geyser / Heating Rod",
    shortLabel: "Geyser",
    icon: "Flame",
    defaultKw: 2.0,
    minKw: 1.5,
    maxKw: 2.5,
    defaultHours: 1,
    minHours: 0,
    maxHours: 3,
    defaultWindow: "off_peak",
    keywords: ["electric geyser", "geyser", "heating rod", "immersion rod", "water heater", "rod"],
  },
  {
    key: "fridge_freezer",
    name: "Fridge / Freezer",
    shortLabel: "Fridge",
    icon: "Refrigerator",
    defaultKw: 0.15,
    minKw: 0.08,
    maxKw: 0.4,
    defaultHours: 10,
    minHours: 0,
    maxHours: 24,
    defaultWindow: "off_peak",
    keywords: ["fridge", "refrigerator", "freezer", "frig"],
  },
  {
    key: "microwave_oven",
    name: "Microwave / Oven",
    shortLabel: "Microwave",
    icon: "Microwave",
    defaultKw: 1.2,
    minKw: 0.8,
    maxKw: 2.2,
    defaultHours: 0.3,
    minHours: 0,
    maxHours: 3,
    defaultWindow: "active_peak",
    keywords: ["microwave", "oven", "electric oven", "air fryer", "airfryer"],
  },
  {
    key: "fan",
    name: "Pedestal / Ceiling Fan",
    shortLabel: "Fan",
    icon: "Fan",
    defaultKw: 0.08,
    minKw: 0.03,
    maxKw: 0.15,
    defaultHours: 10,
    minHours: 0,
    maxHours: 24,
    defaultWindow: "off_peak",
    keywords: ["ceiling fan", "pedestal fan", "table fan", "fan", "pankha", "pankhe", "pankhay", "pankhon"],
  },
  {
    key: "deep_freezer",
    name: "Deep Freezer",
    shortLabel: "Deep Freezer",
    icon: "Snowflake",
    defaultKw: 0.2,
    minKw: 0.1,
    maxKw: 0.5,
    defaultHours: 12,
    minHours: 0,
    maxHours: 24,
    defaultWindow: "off_peak",
    keywords: ["deep freezer", "deepfreezer", "chest freezer"],
  },
];

const PRESET_BY_KEY = new Map<AppliancePresetKey, AppliancePreset>(APPLIANCE_PRESETS.map((p) => [p.key, p]));

/** Keyword → preset pairs, longest phrase first ("deep freezer" beats "freezer"). */
const KEYWORD_INDEX: readonly { keyword: string; preset: AppliancePreset }[] = APPLIANCE_PRESETS.flatMap((preset) =>
  preset.keywords.map((keyword) => ({ keyword, preset })),
).sort((a, b) => b.keyword.length - a.keyword.length);

export function isPresetKey(value: string): value is AppliancePresetKey {
  return PRESET_BY_KEY.has(value as AppliancePresetKey);
}

export function getPreset(key: AppliancePresetKey): AppliancePreset {
  const preset = PRESET_BY_KEY.get(key);
  if (!preset) throw new Error(`Unknown appliance preset: ${key}`);
  return preset;
}

const round2 = (n: number) => Math.round(n * 100) / 100;
const clampHours = (h: number) => Math.min(MAX_HOURS_PER_DAY, Math.max(0, round2(h)));

/**
 * Lowercase, token-friendly form of free text, padded with spaces so phrases can be
 * matched as whole words: " add fridge 0.25 kw ". Keeps digits, decimal points and "%".
 * "a/c" → "ac", "off-peak"/"off peak" → "offpeak".
 */
export function normalizeForMatch(text: string): string {
  const lowered = text
    .toLowerCase()
    .replace(/a\/c/g, "ac")
    .replace(/off[\s_-]*peak/g, "offpeak")
    .replace(/(\d)\.(\d)/g, "$1§$2") // protect decimal points
    .replace(/[^a-z0-9%§]+/g, " ")
    .replace(/§/g, ".")
    .replace(/\s+/g, " ")
    .trim();
  return ` ${lowered} `;
}

/** Whole-word phrase test on normalized text; also accepts simple plurals (s / es). */
export function containsPhrase(normalizedText: string, phrase: string): boolean {
  const p = phrase.trim().toLowerCase();
  return (
    normalizedText.includes(` ${p} `) || normalizedText.includes(` ${p}s `) || normalizedText.includes(` ${p}es `)
  );
}

/** First (longest) preset keyword found in the text, or null. Text may be raw or normalized. */
export function findPresetInText(text: string): { preset: AppliancePreset; keyword: string } | null {
  const normalized = text.startsWith(" ") && text.endsWith(" ") ? text : normalizeForMatch(text);
  for (const entry of KEYWORD_INDEX) {
    if (containsPhrase(normalized, entry.keyword)) return entry;
  }
  return null;
}

/** "ac_inverter__3" → "ac_inverter"; ids without a suffix are returned unchanged. */
export function baseApplianceId(id: string): string {
  const i = id.indexOf(INSTANCE_SEPARATOR);
  return i === -1 ? id : id.slice(0, i);
}

/**
 * Which preset an appliance is an instance of: by id first ("water_motor", "fan__2"),
 * then by name keywords ("Bedroom AC" → ac_inverter). Anything else is "custom".
 */
export function applianceKindOf(appliance: Pick<ApplianceConfig, "id" | "name">): AppliancePresetKey | "custom" {
  const base = baseApplianceId(appliance.id);
  if (isPresetKey(base)) return base;
  return findPresetInText(appliance.name)?.preset.key ?? "custom";
}

/** `base` if free, otherwise `base__2`, `base__3`, … */
export function nextApplianceId(base: string, existing: readonly Pick<ApplianceConfig, "id">[]): string {
  const ids = new Set(existing.map((a) => a.id));
  if (!ids.has(base)) return base;
  for (let n = 2; ; n += 1) {
    const candidate = `${base}${INSTANCE_SEPARATOR}${n}`;
    if (!ids.has(candidate)) return candidate;
  }
}

/** Strip a trailing " #2" instance marker from a display name. */
export function stripInstanceNumber(name: string): string {
  return name.replace(/\s+#\d+$/, "");
}

/** `base` if unused, otherwise `base #2`, `base #3`, … */
export function uniqueApplianceName(base: string, existing: readonly Pick<ApplianceConfig, "name">[]): string {
  const clean = stripInstanceNumber(base.trim()) || "Appliance";
  const names = new Set(existing.map((a) => a.name));
  if (!names.has(clean)) return clean;
  for (let n = 2; ; n += 1) {
    const candidate = `${clean} #${n}`;
    if (!names.has(candidate)) return candidate;
  }
}

export interface ApplianceOverrides {
  name?: string;
  kw?: number;
  hours?: number;
  window?: UsageWindow;
}

/** New instance of a preset. User-supplied values widen the slider ranges instead of being clamped. */
export function createApplianceFromPreset(
  key: AppliancePresetKey,
  existing: readonly ApplianceConfig[],
  overrides: ApplianceOverrides = {},
): ApplianceConfig {
  const p = getPreset(key);
  const kw = round2(overrides.kw !== undefined && overrides.kw > 0 ? overrides.kw : p.defaultKw);
  const hours = clampHours(overrides.hours ?? p.defaultHours);
  const window = overrides.window ?? p.defaultWindow;
  return {
    id: nextApplianceId(p.key, existing),
    name: uniqueApplianceName(overrides.name ?? p.name, existing),
    icon: p.icon,
    defaultKw: kw,
    currentKw: kw,
    minKw: round2(Math.min(p.minKw, kw)),
    maxKw: round2(Math.max(p.maxKw, kw)),
    baselineHoursPerDay: hours,
    simulatedHoursPerDay: hours,
    minHours: Math.min(p.minHours, hours),
    maxHours: Math.min(MAX_HOURS_PER_DAY, Math.max(p.maxHours, hours)),
    baselineWindow: window,
    simulatedWindow: window,
    daysPerMonth: DAYS_PER_MONTH,
  };
}

function slug(text: string): string {
  const s = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 24);
  return s || "appliance";
}

/** Capitalise the first letter, keep the rest as typed ("deep well pump" → "Deep well pump"). */
function displayName(name: string): string {
  const t = name.trim().replace(/\s+/g, " ");
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : "Custom appliance";
}

export interface CustomApplianceInput {
  name: string;
  kw: number;
  hours: number;
  window: UsageWindow;
}

/** A user-defined appliance (icon "Plug"), id "custom_<slug>" (+ "__N" when repeated). */
export function createCustomAppliance(input: CustomApplianceInput, existing: readonly ApplianceConfig[]): ApplianceConfig {
  const kw = round2(input.kw > 0 ? input.kw : CUSTOM_DEFAULT_KW);
  const hours = clampHours(input.hours);
  const name = displayName(input.name);
  return {
    id: nextApplianceId(`custom_${slug(name)}`, existing),
    name: uniqueApplianceName(name, existing),
    icon: "Plug",
    defaultKw: kw,
    currentKw: kw,
    minKw: round2(Math.max(0.01, Math.min(kw, kw * 0.25))),
    maxKw: round2(Math.max(kw * 2, kw + 0.5)),
    baselineHoursPerDay: hours,
    simulatedHoursPerDay: hours,
    minHours: 0,
    maxHours: MAX_HOURS_PER_DAY,
    baselineWindow: input.window,
    simulatedWindow: input.window,
    daysPerMonth: DAYS_PER_MONTH,
  };
}

/**
 * Another unit of the same appliance ("add another AC", "2 ACs"). Copies the source's
 * BASELINE usage into both baseline and simulated, so it adds no savings on its own.
 */
export function cloneAppliance(source: ApplianceConfig, existing: readonly ApplianceConfig[]): ApplianceConfig {
  return {
    ...source,
    id: nextApplianceId(baseApplianceId(source.id), existing),
    name: uniqueApplianceName(stripInstanceNumber(source.name), existing),
    simulatedHoursPerDay: source.baselineHoursPerDay,
    simulatedWindow: source.baselineWindow,
  };
}

/**
 * True when the appliance still carries a stock name for its kind (preset name, the
 * default list's name, or either with a " #N" suffix). Lets the action plan use the
 * standard phrasing ("Run the 1 HP water motor…") for stock items and the user's own
 * name for renamed/custom ones.
 */
export function isStockApplianceName(appliance: Pick<ApplianceConfig, "id" | "name">): boolean {
  const kind = applianceKindOf(appliance);
  if (kind === "custom") return false;
  const stock = new Set([getPreset(kind).name, ...DEFAULT_APPLIANCES.filter((d) => d.id === kind).map((d) => d.name)]);
  return stock.has(stripInstanceNumber(appliance.name));
}

/** Short label for chips: preset short label, or the appliance's own name. */
export function applianceShortLabel(appliance: Pick<ApplianceConfig, "id" | "name">): string {
  const kind = applianceKindOf(appliance);
  if (kind === "custom" || !isStockApplianceName(appliance)) return stripInstanceNumber(appliance.name);
  return getPreset(kind).shortLabel;
}
