/**
 * BijliBrain v2.0 — core domain types.
 * Educational bill-simulation & load-shifting planner for Pakistani households.
 */

export type ProviderType = "K-Electric" | "WAPDA_DISCO";

export type SeasonType = "winter" | "summer";

export type SolarPolicyMode =
  | "self_consumption"
  | "net_billing_2026"
  | "legacy_net_metering";

export type SlabCalcMode = "slab_wide" | "marginal_rate";

export type UsageWindow = "solar_daytime" | "off_peak" | "active_peak";

export interface PeakWindowConfig {
  label: string;
  /** 24h "HH:MM" */
  start: string;
  /** 24h "HH:MM" */
  end: string;
  durationHours: number;
}

export interface BillData {
  id: string;
  title: string;
  provider: ProviderType;
  season: SeasonType;
  /** Optional override of the provider's peak window start, 24h "HH:MM". */
  customPeakStart?: string;
  /** Optional override of the provider's peak window end, 24h "HH:MM". */
  customPeakEnd?: string;
  /** "YYYY-MM" */
  billingMonth: string;
  unitsConsumedTotal: number;
  unitsPeak: number;
  unitsOffPeak: number;
  unitsExportedSolar: number;
  batteryCapacityKwh: number;
  energyChargesPkr: number;
  taxesAndSurchargesPkr: number;
  totalBillPkr: number;
}

export interface ApplianceConfig {
  id: string;
  name: string;
  /** lucide-react icon component name, e.g. "AirVent". */
  icon: string;
  defaultKw: number;
  currentKw: number;
  minKw: number;
  maxKw: number;
  baselineHoursPerDay: number;
  simulatedHoursPerDay: number;
  minHours: number;
  maxHours: number;
  baselineWindow: UsageWindow;
  simulatedWindow: UsageWindow;
  daysPerMonth: number;
}

/** One domestic tariff slab. `maxUnits: null` means open-ended (e.g. 700+). */
export interface DomesticSlab {
  label: string;
  minUnits: number;
  maxUnits: number | null;
  ratePkrPerKwh: number;
  /** True for slabs that qualify for protected-consumer pricing (≤ 200 units). */
  isProtected: boolean;
}

export interface SavingsRange {
  conservative: number;
  likely: number;
  optimistic: number;
}

export interface BaselineResult {
  totalGridUnits: number;
  peakGridUnits: number;
  offPeakGridUnits: number;
  netBillableUnits: number;
  slabLabel: string;
  slabLimit: number;
  unitsOverSlab: number;
  protectedStatusAtRisk: boolean;
  energyCostPkr: number;
  taxesPkr: number;
  totalBillPkr: number;
}

export interface SimulatedResult extends BaselineResult {
  solarSelfConsumedAddedKwh: number;
  batteryPeakOffsetKwh: number;
}

export interface SimulationResult {
  activePeakWindow: PeakWindowConfig;
  baseline: BaselineResult;
  simulated: SimulatedResult;
  slabDropped: boolean;
  slabDropMessage: string;
  peakUnitsReduced: number;
  monthlyEnergySavingsRange: SavingsRange;
  annualizedEnergySavingsLikely: number;
  assumptionsSummary: string;
}

/** Household routine + shareable WhatsApp messages built from a simulation. */
export interface ActionPlan {
  tips: string[];
  romanUrduMessage: string;
  englishMessage: string;
}

/** Bill fields a vision/OCR pass can extract (user must confirm before use). */
export type ParsedBillFields = Pick<
  BillData,
  | "provider"
  | "season"
  | "billingMonth"
  | "unitsConsumedTotal"
  | "unitsPeak"
  | "unitsOffPeak"
  | "unitsExportedSolar"
  | "batteryCapacityKwh"
  | "energyChargesPkr"
  | "taxesAndSurchargesPkr"
  | "totalBillPkr"
>;

export type ParseBillSource = "gemini" | "openai" | "demo_fallback";

export type ParseBillResponse =
  | {
      ok: true;
      fields: ParsedBillFields;
      fallbackUsed: boolean;
      source: ParseBillSource;
      notes?: string;
    }
  | {
      ok: false;
      error: string;
    };

/* ------------------------------------------------------------------ */
/* Dynamic appliances                                                  */
/* ------------------------------------------------------------------ */

/** Catalog keys for appliances that can be added from presets (manual page or intake bot). */
export type AppliancePresetKey =
  | "ac_inverter"
  | "water_motor"
  | "electric_iron"
  | "washing_machine"
  | "electric_geyser"
  | "fridge_freezer"
  | "deep_freezer"
  | "microwave_oven"
  | "fan";

/** A preset appliance definition. New instances are created from it. */
export interface AppliancePreset {
  key: AppliancePresetKey;
  /** Display name for new instances, e.g. "1.5-Ton Inverter AC". */
  name: string;
  /** Short label for chips and menus, e.g. "AC". */
  shortLabel: string;
  /** lucide-react icon component name. */
  icon: string;
  defaultKw: number;
  minKw: number;
  maxKw: number;
  defaultHours: number;
  minHours: number;
  maxHours: number;
  defaultWindow: UsageWindow;
  /** Lowercase English + Roman Urdu phrases that identify this appliance in text. */
  keywords: readonly string[];
}

/* ------------------------------------------------------------------ */
/* Usage Intake Bot                                                    */
/* ------------------------------------------------------------------ */

export type IntakeMessageRole = "bot" | "user";

export interface IntakeQuickReply {
  id: string;
  label: string;
  /** Text sent to the bot when the chip is tapped (must be parseable by the engine). */
  value: string;
}

export interface BillIntakeMessage {
  id: string;
  role: IntakeMessageRole;
  text: string;
  quickReplies?: IntakeQuickReply[];
  /** What the reply changed, e.g. "Added Fridge / Freezer · Removed Electric Geyser". */
  appliedSummary?: string;
}

export type IntakeStep = "appliances_and_count" | "timing_and_hours" | "battery_and_solar" | "refinement";

export interface IntakeBotState {
  step: IntakeStep;
  messages: BillIntakeMessage[];
  /** Appliance the bot last asked about; bare replies ("solar", "2 h", "1.5 kW") apply to it. */
  pendingApplianceId?: string;
}
