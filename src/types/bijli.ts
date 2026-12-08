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
