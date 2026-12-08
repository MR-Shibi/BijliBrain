/**
 * BijliBrain v2.0 — deterministic client-side tariff / load-shifting engine.
 *
 * Pure function, no I/O, no randomness. Runs in well under 5 ms.
 *
 * Modelling approach ("delta-anchored"):
 *   The baseline energy cost is anchored to the real bill
 *   (`bill.energyChargesPkr`). The engine never tries to re-derive the whole
 *   bill from tariffs; it prices only the *change* between baseline and
 *   simulated grid usage, then subtracts that from the anchor. This keeps the
 *   baseline exact and makes "no changes ⇒ zero savings" hold by construction.
 */

import {
  DOMESTIC_SLABS,
  KE_TOU,
  PROTECTED_SLAB_LIMIT,
  SOLAR_BUYBACK_RATE_2026_PKR,
  TOU_OFF_PEAK_RATE_PKR,
  TOU_PEAK_RATE_PKR,
  WAPDA_DEFAULT_TOU,
} from "@/data/tariffs";
import type {
  ApplianceConfig,
  BaselineResult,
  BillData,
  DomesticSlab,
  PeakWindowConfig,
  SimulatedResult,
  SimulationResult,
  SlabCalcMode,
  SolarPolicyMode,
  UsageWindow,
} from "@/types/bijli";

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export interface BillSimulationParams {
  bill: BillData;
  appliances: ApplianceConfig[];
  solarPolicy: SolarPolicyMode;
  slabCalcMode: SlabCalcMode;
  /** Share of daily battery capacity reserved for evening peak (0–100). Default 80. */
  batteryPeakAllocationPercent?: number;
}

export const DEFAULT_BATTERY_PEAK_ALLOCATION_PERCENT = 80;

// ---------------------------------------------------------------------------
// Engine constants
// ---------------------------------------------------------------------------

/** Share of battery capacity assumed already used for peak in the baseline bill. */
const BASELINE_BATTERY_PEAK_SHARE_PERCENT = 30;
/** Usable round-trip efficiency of the battery. */
const BATTERY_ROUND_TRIP_EFFICIENCY = 0.85;
/** Battery cycles per billing month. */
const BATTERY_CYCLE_DAYS = 30;
/** Boundaries that earn a slab_wide step-down bonus when crossed. */
const SLAB_STEP_BOUNDARIES: readonly number[] = [700, 600, 500, 400, 300, 200];
/** Slab step credit is capped at this share of marginal savings. */
const SLAB_STEP_CAP_SHARE = 0.25;
/** Within this many units of the protected limit counts as "at risk". */
const PROTECTED_RISK_BUFFER_UNITS = 20;

// ---------------------------------------------------------------------------
// Internal types
// ---------------------------------------------------------------------------

type WindowTotals = Record<UsageWindow, number>;

/** Grid-side state of a month: imports per ToU band plus solar exports. */
interface GridState {
  peakUnits: number;
  offPeakUnits: number;
  exportedUnits: number;
}

interface BillableUnits {
  peak: number;
  offPeak: number;
  net: number;
}

interface SlabMeta {
  slabLabel: string;
  slabLimit: number;
  unitsOverSlab: number;
  protectedStatusAtRisk: boolean;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Resolve the ToU peak window that applies to this bill. */
export function resolvePeakWindow(bill: BillData): PeakWindowConfig {
  if (bill.provider === "K-Electric") {
    return KE_TOU[bill.season];
  }
  if (bill.customPeakStart && bill.customPeakEnd) {
    return {
      label: "Custom DISCO Peak",
      start: bill.customPeakStart,
      end: bill.customPeakEnd,
      durationHours: 4,
    };
  }
  return WAPDA_DEFAULT_TOU;
}

function sumKwhByWindow(
  appliances: readonly ApplianceConfig[],
  state: "baseline" | "simulated",
): WindowTotals {
  const totals: WindowTotals = { active_peak: 0, off_peak: 0, solar_daytime: 0 };
  for (const a of appliances) {
    const hours = state === "baseline" ? a.baselineHoursPerDay : a.simulatedHoursPerDay;
    const window = state === "baseline" ? a.baselineWindow : a.simulatedWindow;
    totals[window] += a.currentKw * hours * a.daysPerMonth;
  }
  return totals;
}

function clampPercent(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) {
    return DEFAULT_BATTERY_PEAK_ALLOCATION_PERCENT;
  }
  return Math.min(100, Math.max(0, value));
}

function slabIndexFor(units: number): number {
  const u = Math.max(0, Math.round(units));
  const idx = DOMESTIC_SLABS.findIndex((s) => s.maxUnits === null || u <= s.maxUnits);
  return idx === -1 ? DOMESTIC_SLABS.length - 1 : idx;
}

function slabFor(units: number): DomesticSlab {
  return DOMESTIC_SLABS[slabIndexFor(units)];
}

/**
 * Slab metadata for a monthly unit count.
 * - `slabLimit`: the boundary to get back under to drop one slab
 *   (e.g. 600 for 640 units). For the first slab it is that slab's ceiling.
 * - `unitsOverSlab`: units above `slabLimit` (0 in the first slab).
 * - `protectedStatusAtRisk`: over, or within 20 units of, the 200-unit limit.
 */
function describeSlab(units: number): SlabMeta {
  const u = Math.max(0, Math.round(units));
  const idx = slabIndexFor(u);
  const slab = DOMESTIC_SLABS[idx];
  const isFirst = idx === 0;
  const slabLimit = isFirst ? (slab.maxUnits ?? 0) : slab.minUnits - 1;
  return {
    slabLabel: slab.label,
    slabLimit,
    unitsOverSlab: isFirst ? 0 : u - slabLimit,
    protectedStatusAtRisk: u > PROTECTED_SLAB_LIMIT - PROTECTED_RISK_BUFFER_UNITS,
  };
}

/** Units that are actually billed, per solar policy. */
function billableUnits(state: GridState, policy: SolarPolicyMode): BillableUnits {
  const peak = Math.max(0, Math.round(state.peakUnits));
  const offPeak =
    policy === "legacy_net_metering"
      ? // Exports net 1:1 against off-peak imports only; never against peak.
        Math.max(0, Math.round(state.offPeakUnits - Math.max(0, state.exportedUnits)))
      : Math.max(0, Math.round(state.offPeakUnits));
  return { peak, offPeak, net: peak + offPeak };
}

/**
 * Modelled energy cost of a grid state. Only differences between two
 * states are used, so tariff/anchor mismatches cancel out.
 */
function modelledEnergyCostPkr(state: GridState, policy: SolarPolicyMode): number {
  const units = billableUnits(state, policy);
  const importCost = units.peak * TOU_PEAK_RATE_PKR + units.offPeak * TOU_OFF_PEAK_RATE_PKR;
  const exportCredit =
    policy === "net_billing_2026" ? Math.max(0, state.exportedUnits) * SOLAR_BUYBACK_RATE_2026_PKR : 0;
  return importCost - exportCredit;
}

/**
 * slab_wide step adjustment: when net units cross a slab boundary, the whole
 * remaining bill re-prices at the new slab rate. Bounded to 25% of the
 * marginal change so multi-slab jumps stay realistic. Symmetric: crossing
 * upward adds a bounded penalty.
 */
function slabStepAdjustmentPkr(baseUnits: number, simUnits: number, marginalSavingsPkr: number): number {
  const crossedDown = SLAB_STEP_BOUNDARIES.some((b) => baseUnits > b && simUnits <= b);
  const crossedUp = SLAB_STEP_BOUNDARIES.some((b) => simUnits > b && baseUnits <= b);

  if (crossedDown && marginalSavingsPkr > 0) {
    const raw = (slabFor(baseUnits).ratePkrPerKwh - slabFor(simUnits).ratePkrPerKwh) * simUnits;
    return Math.min(Math.max(0, raw), SLAB_STEP_CAP_SHARE * marginalSavingsPkr);
  }
  if (crossedUp && marginalSavingsPkr < 0) {
    const raw = (slabFor(simUnits).ratePkrPerKwh - slabFor(baseUnits).ratePkrPerKwh) * baseUnits;
    return -Math.min(Math.max(0, raw), SLAB_STEP_CAP_SHARE * -marginalSavingsPkr);
  }
  return 0;
}

function buildSlabDropMessage(baseUnits: number, simUnits: number): { dropped: boolean; message: string } {
  const baseIdx = slabIndexFor(baseUnits);
  const simIdx = slabIndexFor(simUnits);
  const baseSlab = DOMESTIC_SLABS[baseIdx];
  const simSlab = DOMESTIC_SLABS[simIdx];
  const b = Math.round(baseUnits);
  const s = Math.round(simUnits);

  if (simIdx < baseIdx) {
    const steps = baseIdx - simIdx;
    const regainedProtected = b > PROTECTED_SLAB_LIMIT && s <= PROTECTED_SLAB_LIMIT;
    return {
      dropped: true,
      message:
        `Dropped ${steps} slab${steps > 1 ? "s" : ""}: ${baseSlab.label} → ${simSlab.label} ` +
        `(${b} → ${s} net units).` +
        (regainedProtected ? ` Back within the ${PROTECTED_SLAB_LIMIT}-unit protected limit.` : ""),
    };
  }
  if (simIdx > baseIdx) {
    return {
      dropped: false,
      message: `Moved up a slab: ${baseSlab.label} → ${simSlab.label} (${b} → ${s} net units).`,
    };
  }
  const meta = describeSlab(s);
  return {
    dropped: false,
    message:
      meta.unitsOverSlab > 0
        ? `Still in the ${simSlab.label} slab — cut ${meta.unitsOverSlab} more unit${meta.unitsOverSlab === 1 ? "" : "s"} to drop below ${meta.slabLimit}.`
        : `Already in the lowest slab (${simSlab.label}).`,
  };
}

const POLICY_DESCRIPTIONS: Record<SolarPolicyMode, string> = {
  self_consumption:
    "Self-consumption: only load moved into solar hours is credited (up to surplus solar); exports earn nothing and never cancel peak imports.",
  net_billing_2026: `Net billing 2026: imports billed at ToU rates; exports credited separately at Rs. ${SOLAR_BUYBACK_RATE_2026_PKR.toFixed(2)}/kWh, never cancelling peak imports 1:1.`,
  legacy_net_metering:
    "Legacy net metering: exports net 1:1 against off-peak imports only; evening peak units stay billed at the peak rate.",
};

// ---------------------------------------------------------------------------
// Main entry point
// ---------------------------------------------------------------------------

export function runBillSimulation(params: BillSimulationParams): SimulationResult {
  const { bill, appliances, solarPolicy, slabCalcMode } = params;
  const batteryPct = clampPercent(params.batteryPeakAllocationPercent);
  const activePeakWindow = resolvePeakWindow(bill);

  // --- 1. Appliance load deltas per usage window ----------------------------
  const baseW = sumKwhByWindow(appliances, "baseline");
  const simW = sumKwhByWindow(appliances, "simulated");

  const hasSolar = bill.unitsExportedSolar > 0;
  const solarWindowDelta = simW.solar_daytime - baseW.solar_daytime;
  let exportsSim = bill.unitsExportedSolar;
  let solarSelfConsumedAddedKwh = 0;
  let solarWindowGridSpillKwh = 0;

  if (!hasSolar) {
    // No surplus solar: daytime load is simply off-peak grid load.
    solarWindowGridSpillKwh = solarWindowDelta;
  } else if (solarWindowDelta >= 0) {
    // Load moved into solar hours absorbs surplus that was being exported.
    solarSelfConsumedAddedKwh = Math.min(solarWindowDelta, exportsSim);
    exportsSim -= solarSelfConsumedAddedKwh;
    solarWindowGridSpillKwh = solarWindowDelta - solarSelfConsumedAddedKwh;
  } else {
    // Load moved out of solar hours frees solar for export.
    exportsSim += -solarWindowDelta;
  }

  const deltaPeakGridKwh = simW.active_peak - baseW.active_peak;
  const deltaOffPeakGridKwh = simW.off_peak - baseW.off_peak + solarWindowGridSpillKwh;

  // --- 2. Battery peak shaving (only the extra above the 30% baseline share)
  let batteryPeakOffsetKwh = 0;
  let batteryGridChargeKwh = 0;
  if (bill.batteryCapacityKwh > 0) {
    const extraPeakShaving = Math.max(
      0,
      ((batteryPct - BASELINE_BATTERY_PEAK_SHARE_PERCENT) / 100) *
        bill.batteryCapacityKwh *
        BATTERY_CYCLE_DAYS *
        BATTERY_ROUND_TRIP_EFFICIENCY,
    );
    const peakAfterLoadChanges = Math.max(0, Math.round(bill.unitsPeak + deltaPeakGridKwh));
    batteryPeakOffsetKwh = Math.min(bill.unitsPeak, peakAfterLoadChanges, Math.round(extraPeakShaving));

    // Energy to charge the battery comes from surplus solar first, then off-peak grid.
    const chargeNeededKwh = batteryPeakOffsetKwh / BATTERY_ROUND_TRIP_EFFICIENCY;
    const chargeFromSolar = Math.min(chargeNeededKwh, Math.max(0, exportsSim));
    exportsSim -= chargeFromSolar;
    batteryGridChargeKwh = chargeNeededKwh - chargeFromSolar;
  }

  // --- 3. Adjusted grid units ------------------------------------------------
  const simPeakUnits = Math.max(0, Math.round(bill.unitsPeak + deltaPeakGridKwh - batteryPeakOffsetKwh));
  const simOffPeakUnits = Math.max(0, Math.round(bill.unitsOffPeak + deltaOffPeakGridKwh + batteryGridChargeKwh));
  const simTotalGridUnits = simPeakUnits + simOffPeakUnits;

  const baseState: GridState = {
    peakUnits: bill.unitsPeak,
    offPeakUnits: bill.unitsOffPeak,
    exportedUnits: bill.unitsExportedSolar,
  };
  const simState: GridState = {
    peakUnits: simPeakUnits,
    offPeakUnits: simOffPeakUnits,
    exportedUnits: exportsSim,
  };

  // --- 4. Policy-specific billable units & energy cost ----------------------
  const baseBillable = billableUnits(baseState, solarPolicy);
  const simBillable = billableUnits(simState, solarPolicy);

  const marginalSavingsPkr =
    modelledEnergyCostPkr(baseState, solarPolicy) - modelledEnergyCostPkr(simState, solarPolicy);
  const slabStepPkr =
    slabCalcMode === "slab_wide"
      ? slabStepAdjustmentPkr(baseBillable.net, simBillable.net, marginalSavingsPkr)
      : 0;

  const baselineEnergyCost = bill.energyChargesPkr;
  const simulatedEnergyCost = Math.max(0, Math.round(baselineEnergyCost - marginalSavingsPkr - slabStepPkr));
  const taxesPkr = bill.taxesAndSurchargesPkr;

  const baseline: BaselineResult = {
    totalGridUnits: bill.unitsPeak + bill.unitsOffPeak,
    peakGridUnits: bill.unitsPeak,
    offPeakGridUnits: bill.unitsOffPeak,
    netBillableUnits: baseBillable.net,
    ...describeSlab(baseBillable.net),
    energyCostPkr: baselineEnergyCost,
    taxesPkr,
    totalBillPkr: baselineEnergyCost + taxesPkr,
  };

  const simulated: SimulatedResult = {
    totalGridUnits: simTotalGridUnits,
    peakGridUnits: simPeakUnits,
    offPeakGridUnits: simOffPeakUnits,
    solarSelfConsumedAddedKwh: Math.round(solarSelfConsumedAddedKwh * 10) / 10,
    batteryPeakOffsetKwh,
    netBillableUnits: simBillable.net,
    ...describeSlab(simBillable.net),
    energyCostPkr: simulatedEnergyCost,
    taxesPkr,
    totalBillPkr: simulatedEnergyCost + taxesPkr,
  };

  // --- 5. Savings range & messaging ------------------------------------------
  const likely = Math.max(0, Math.round(baseline.energyCostPkr - simulated.energyCostPkr));
  const { dropped, message } = buildSlabDropMessage(baseBillable.net, simBillable.net);

  const assumptionsSummary = [
    `Peak window: ${activePeakWindow.start}–${activePeakWindow.end} (${activePeakWindow.label}).`,
    POLICY_DESCRIPTIONS[solarPolicy],
    slabCalcMode === "slab_wide"
      ? `Slab-wide mode: marginal savings plus a slab step-down credit capped at ${SLAB_STEP_CAP_SHARE * 100}% of marginal savings.`
      : "Marginal-rate mode: only units actually removed are priced.",
    `Rates: peak Rs. ${TOU_PEAK_RATE_PKR.toFixed(2)}/kWh, off-peak Rs. ${TOU_OFF_PEAK_RATE_PKR.toFixed(2)}/kWh.`,
    bill.batteryCapacityKwh > 0
      ? `Battery: ${bill.batteryCapacityKwh} kWh at ${batteryPct}% evening allocation; first ${BASELINE_BATTERY_PEAK_SHARE_PERCENT}% assumed already in the bill; ${BATTERY_ROUND_TRIP_EFFICIENCY * 100}% efficiency; charged from surplus solar first, then off-peak grid.`
      : "No battery.",
    "Baseline anchored to the bill's energy charges; taxes & surcharges held constant (real savings may be slightly higher).",
    "Educational estimate only — not an official tariff calculation.",
  ].join(" ");

  return {
    activePeakWindow,
    baseline,
    simulated,
    slabDropped: dropped,
    slabDropMessage: message,
    peakUnitsReduced: Math.max(0, bill.unitsPeak - simPeakUnits),
    monthlyEnergySavingsRange: {
      conservative: Math.round(likely * 0.78),
      likely,
      optimistic: Math.round(likely * 1.18),
    },
    annualizedEnergySavingsLikely: likely * 12,
    assumptionsSummary,
  };
}
