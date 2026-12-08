/**
 * Verification script for the BijliBrain tariff engine.
 * Run: npx tsx scripts/verifyEngine.ts
 */

import { DEFAULT_APPLIANCES } from "../src/data/appliances";
import { SAMPLE_BILLS } from "../src/data/sampleBills";
import { runBillSimulation } from "../src/lib/tariffEngine";
import type { ApplianceConfig, SimulationResult, SlabCalcMode, SolarPolicyMode } from "../src/types/bijli";

const POLICIES: SolarPolicyMode[] = ["self_consumption", "net_billing_2026", "legacy_net_metering"];
const SLAB_MODES: SlabCalcMode[] = ["slab_wide", "marginal_rate"];

let failures = 0;
function check(label: string, condition: boolean, detail = ""): void {
  console.log(`  ${condition ? "PASS" : "FAIL"}  ${label}${detail ? ` — ${detail}` : ""}`);
  if (!condition) failures += 1;
}

const pkr = (n: number): string => `Rs. ${n.toLocaleString("en-PK")}`;

const heroBill = SAMPLE_BILLS[0];

// ---------------------------------------------------------------------------
// Test Case 1 — Baseline invariant
// ---------------------------------------------------------------------------
console.log("\nTest Case 1 — Baseline invariant (all sample bills × policies × slab modes, battery 30%)");
for (const bill of SAMPLE_BILLS) {
  for (const solarPolicy of POLICIES) {
    for (const slabCalcMode of SLAB_MODES) {
      const r = runBillSimulation({
        bill,
        appliances: DEFAULT_APPLIANCES,
        solarPolicy,
        slabCalcMode,
        batteryPeakAllocationPercent: 30,
      });
      check(
        `${bill.id} / ${solarPolicy} / ${slabCalcMode}`,
        r.simulated.energyCostPkr === bill.energyChargesPkr && r.monthlyEnergySavingsRange.likely === 0,
        `sim energy ${pkr(r.simulated.energyCostPkr)}, likely ${pkr(r.monthlyEnergySavingsRange.likely)}`,
      );
    }
  }
}

// ---------------------------------------------------------------------------
// Test Case 2 — Hero demo
// ---------------------------------------------------------------------------
const heroAppliances: ApplianceConfig[] = DEFAULT_APPLIANCES.map((a) => {
  if (a.id === "water_motor" || a.id === "electric_iron") {
    return { ...a, simulatedWindow: "solar_daytime" };
  }
  if (a.id === "ac_inverter") {
    return { ...a, simulatedHoursPerDay: 2.0 };
  }
  return { ...a };
});

function printResult(r: SimulationResult): void {
  const b = r.baseline;
  const s = r.simulated;
  console.log(`    Units (peak / off-peak / total grid):  ${b.peakGridUnits} / ${b.offPeakGridUnits} / ${b.totalGridUnits}  →  ${s.peakGridUnits} / ${s.offPeakGridUnits} / ${s.totalGridUnits}`);
  console.log(`    Net billable units:                    ${b.netBillableUnits}  →  ${s.netBillableUnits}`);
  console.log(`    Peak units reduced:                    ${r.peakUnitsReduced} (battery offset ${s.batteryPeakOffsetKwh} kWh, solar self-use +${s.solarSelfConsumedAddedKwh} kWh)`);
  console.log(`    Slab:                                  ${b.slabLabel}  →  ${s.slabLabel}`);
  console.log(`    ${r.slabDropMessage}`);
  console.log(`    Energy cost:                           ${pkr(b.energyCostPkr)}  →  ${pkr(s.energyCostPkr)}`);
  console.log(`    Total bill (energy + taxes):           ${pkr(b.totalBillPkr)}  →  ${pkr(s.totalBillPkr)}`);
  const sr = r.monthlyEnergySavingsRange;
  console.log(`    Monthly savings  C / L / O:            ${pkr(sr.conservative)} / ${pkr(sr.likely)} / ${pkr(sr.optimistic)}`);
  console.log(`    Annualized (likely):                   ${pkr(r.annualizedEnergySavingsLikely)}`);
}

console.log(`\nTest Case 2 — Hero demo (${heroBill.title})`);
console.log("  Changes: water motor + iron → solar daytime, AC 3.0 → 2.0 h/day, battery allocation 90%");

const heroRuns: Record<string, SimulationResult> = {};
for (const solarPolicy of POLICIES) {
  for (const slabCalcMode of SLAB_MODES) {
    const r = runBillSimulation({
      bill: heroBill,
      appliances: heroAppliances,
      solarPolicy,
      slabCalcMode,
      batteryPeakAllocationPercent: 90,
    });
    heroRuns[`${solarPolicy}/${slabCalcMode}`] = r;
    console.log(`\n  [${solarPolicy} · ${slabCalcMode}]`);
    printResult(r);
  }
}

console.log(`\n  Peak window: ${heroRuns["net_billing_2026/slab_wide"].activePeakWindow.start}–${heroRuns["net_billing_2026/slab_wide"].activePeakWindow.end}`);
console.log(`  Assumptions: ${heroRuns["net_billing_2026/slab_wide"].assumptionsSummary}`);

console.log("\n  Sanity checks");
for (const solarPolicy of POLICIES) {
  const wide = heroRuns[`${solarPolicy}/slab_wide`];
  const marginal = heroRuns[`${solarPolicy}/marginal_rate`];
  check(`${solarPolicy}: slab_wide ≥ marginal_rate`, wide.monthlyEnergySavingsRange.likely >= marginal.monthlyEnergySavingsRange.likely);
  check(
    `${solarPolicy}: slab step credit ≤ 25% of marginal`,
    wide.monthlyEnergySavingsRange.likely <= Math.round(marginal.monthlyEnergySavingsRange.likely * 1.25) + 1,
  );
  check(`${solarPolicy}: peak units reduced > 0`, marginal.peakUnitsReduced > 0);
}

// ---------------------------------------------------------------------------
// Performance
// ---------------------------------------------------------------------------
const ITERATIONS = 2000;
const t0 = performance.now();
for (let i = 0; i < ITERATIONS; i += 1) {
  runBillSimulation({
    bill: heroBill,
    appliances: heroAppliances,
    solarPolicy: "net_billing_2026",
    slabCalcMode: "slab_wide",
    batteryPeakAllocationPercent: 90,
  });
}
const avgMs = (performance.now() - t0) / ITERATIONS;
console.log("\nPerformance");
check("average run < 5 ms", avgMs < 5, `${avgMs.toFixed(4)} ms/run over ${ITERATIONS} runs`);

console.log(failures === 0 ? "\nAll checks passed.\n" : `\n${failures} check(s) FAILED.\n`);
process.exit(failures === 0 ? 0 : 1);
