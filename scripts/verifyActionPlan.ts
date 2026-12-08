/**
 * Verification script for the action-plan generator with dynamic appliance lists.
 * Run: npx tsx scripts/verifyActionPlan.ts
 */

import {
  applianceKindOf,
  cloneAppliance,
  createApplianceFromPreset,
  createCustomAppliance,
} from "../src/data/appliancePresets";
import { DEFAULT_APPLIANCES } from "../src/data/appliances";
import { SAMPLE_BILLS } from "../src/data/sampleBills";
import { generateActionPlan } from "../src/lib/actionPlanGenerator";
import { runBillSimulation } from "../src/lib/tariffEngine";
import type { ActionPlan, ApplianceConfig, BillData, UsageWindow } from "../src/types/bijli";

const UR_DISCLAIMER =
  "Note: Yeh estimated energy savings hain; final bill taxes, FPA/QTA adjustments aur actual usage par depend karta hai.";
const EN_DISCLAIMER =
  "Note: These are estimated energy savings; the final bill depends on taxes, FPA/QTA adjustments and actual usage.";
const PEAK = "6:00 PM – 10:00 PM";

let failures = 0;
function check(label: string, condition: boolean, detail = ""): void {
  console.log(`  ${condition ? "PASS" : "FAIL"}  ${label}${detail ? ` — ${detail}` : ""}`);
  if (!condition) failures += 1;
}

const heroBill = SAMPLE_BILLS[0];
const wapdaBill = SAMPLE_BILLS[1];

/** Fresh copies so no scenario can leak edits into another. */
const defaults = (): ApplianceConfig[] => DEFAULT_APPLIANCES.map((a) => ({ ...a }));

function byId(list: readonly ApplianceConfig[], id: string): ApplianceConfig {
  const found = list.find((a) => a.id === id);
  if (!found) throw new Error(`Test setup: missing appliance "${id}"`);
  return found;
}

function shifted(a: ApplianceConfig, window: UsageWindow): ApplianceConfig {
  return { ...a, simulatedWindow: window };
}

function buildPlan(bill: BillData, appliances: ApplianceConfig[], battery: number): ActionPlan | Error {
  try {
    const result = runBillSimulation({
      bill,
      appliances,
      solarPolicy: "self_consumption",
      slabCalcMode: "marginal_rate",
      batteryPeakAllocationPercent: battery,
    });
    return generateActionPlan(bill, appliances, result, battery);
  } catch (err) {
    return err instanceof Error ? err : new Error(String(err));
  }
}

/** Builds a plan and applies the checks every plan must pass. Returns null if it threw. */
function scenario(title: string, bill: BillData, appliances: ApplianceConfig[], battery = 90): ActionPlan | null {
  console.log(`\n${title}`);
  const plan = buildPlan(bill, appliances, battery);
  check("generates without throwing", !(plan instanceof Error), plan instanceof Error ? plan.message : "");
  if (plan instanceof Error) return null;

  check("3–5 tips", plan.tips.length >= 3 && plan.tips.length <= 5, `${plan.tips.length} tips`);
  check("no duplicate tips", new Set(plan.tips).size === plan.tips.length);
  check("every tip is listed in the English message", plan.tips.every((t) => plan.englishMessage.includes(`• ${t}`)));
  check(
    "Roman Urdu message lists as many tips",
    plan.romanUrduMessage.split("\n").filter((line) => line.startsWith("• ")).length === plan.tips.length,
  );
  check("Roman Urdu disclaimer present", plan.romanUrduMessage.includes(UR_DISCLAIMER));
  check("English disclaimer present", plan.englishMessage.includes(EN_DISCLAIMER));
  return plan;
}

const countMatching = (tips: readonly string[], pattern: RegExp): number => tips.filter((t) => pattern.test(t)).length;

// ---------------------------------------------------------------------------
// Test 1 — Hero demo
// ---------------------------------------------------------------------------
const heroAppliances = defaults().map((a): ApplianceConfig => {
  if (a.id === "water_motor" || a.id === "electric_iron") return shifted(a, "solar_daytime");
  if (a.id === "ac_inverter") return { ...a, simulatedHoursPerDay: 2 };
  return a;
});
const HERO_TIPS = [
  `Trim 1.5-ton AC runtime by 1.0 hr/day during the ${PEAK} peak window.`,
  "Run the 1 HP water motor during solar hours (11:00 AM – 3:00 PM) instead of peak evening hours.",
  `Iron clothes outside the active peak window (${PEAK}).`,
  `Reserve the 5 kWh battery to power essential evening loads during ${PEAK}.`,
];
const hero = scenario("Test 1 — Hero demo (motor + iron → solar, AC 3 h → 2 h, battery 90%)", heroBill, heroAppliances);
if (hero) {
  check("exactly 4 tips", hero.tips.length === HERO_TIPS.length, `${hero.tips.length} tips`);
  HERO_TIPS.forEach((expected, i) => check(`tip ${i + 1} matches`, hero.tips[i] === expected, hero.tips[i] ?? "(missing)"));
  check(
    "Roman Urdu AC tip unchanged",
    hero.romanUrduMessage.includes(`• AC (1.5 ton) ko peak time (${PEAK}) mein rozana 1.0 ghanta kam chalayen.`),
  );
  check(
    "Roman Urdu motor tip unchanged",
    hero.romanUrduMessage.includes(
      "• Paani ki motor (1 HP) dopahar solar time (11:00 AM – 3:00 PM) mein chalayen, shaam ke peak time mein nahi.",
    ),
  );
  check(
    "Roman Urdu iron tip unchanged",
    hero.romanUrduMessage.includes(`• Kapron ki istri peak time (${PEAK}) se pehle ya baad mein karein.`),
  );
  check(
    "Roman Urdu battery tip unchanged",
    hero.romanUrduMessage.includes(
      `• 5 kWh battery ko shaam ${PEAK} ke zaroori kaamon (pankhe, lights, fridge) ke liye bacha kar rakhein.`,
    ),
  );
  check("English header unchanged", hero.englishMessage.startsWith("*⚡ Bijli Bachat Plan: Our Household Routine*\n"));
  check("Roman Urdu header unchanged", hero.romanUrduMessage.startsWith("*⚡ Bijli Bachat Plan: Ghar ke liye*\n"));
  check("savings range line present", /Estimated savings: \*Rs\. [\d,]+ – Rs\. [\d,]+ per month\* in energy charges\./.test(hero.englishMessage));
}

// ---------------------------------------------------------------------------
// Test 2 — Empty appliance list
// ---------------------------------------------------------------------------
const empty = scenario("Test 2 — Empty appliance list (hero bill, battery 90%)", heroBill, []);
if (empty) {
  check(
    "heavy-load tip falls back to the stock list",
    empty.tips.includes(`Avoid running heavy loads (iron, water motor, washing machine, geyser) during ${PEAK}.`),
  );
  check(
    "Roman Urdu heavy-load fallback",
    empty.romanUrduMessage.includes(`• Peak time (${PEAK}) mein bhaari cheezein (istri, motor, washing machine, geyser) na chalayen.`),
  );
}
scenario("Test 2b — Empty appliance list (WAPDA bill, no battery)", wapdaBill, [], 0);

// ---------------------------------------------------------------------------
// Test 3 — Two identical shifted motors
// ---------------------------------------------------------------------------
{
  const base = defaults();
  const withClone = [...base, cloneAppliance(byId(base, "water_motor"), base)];
  const motors = withClone.map((a) => (a.id.startsWith("water_motor") ? shifted(a, "solar_daytime") : a));
  check("clone gets id water_motor__2", motors.some((a) => a.id === "water_motor__2"));
  const plan = scenario("Test 3 — Two water motors, both moved to solar hours", heroBill, motors);
  if (plan) {
    check("exactly one water-motor tip", countMatching(plan.tips, /water motor/i) === 1, plan.tips.join(" | "));
    check(
      "exactly one Roman Urdu motor tip",
      plan.romanUrduMessage.split("\n").filter((l) => l.startsWith("• Paani ki motor")).length === 1,
    );
  }
}

// ---------------------------------------------------------------------------
// Test 4 — Custom appliance "Heater" moved out of peak
// ---------------------------------------------------------------------------
{
  const base = defaults();
  const heater = createCustomAppliance({ name: "Heater", kw: 1.5, hours: 2, window: "active_peak" }, base);
  check('"Heater" is a custom kind', applianceKindOf(heater) === "custom", `${heater.id} → ${applianceKindOf(heater)}`);
  const plan = scenario('Test 4 — Custom "Heater" moved to off-peak', heroBill, [...base, shifted(heater, "off_peak")]);
  if (plan) {
    check(
      "generic tip names the Heater",
      plan.tips.includes("Move the Heater out of the evening peak to off-peak hours (late night or early morning)."),
      plan.tips.join(" | "),
    );
    check(
      "Roman Urdu generic tip names the Heater",
      plan.romanUrduMessage.includes("• Heater ko shaam ke peak se hata kar off-peak time (raat der se ya subah sawere) mein chalayen."),
    );
  }
}

// ---------------------------------------------------------------------------
// Test 5 — "Bedroom AC" trimmed (kind via name, and a renamed default)
// ---------------------------------------------------------------------------
{
  const base = defaults();
  const bedroomAc = createCustomAppliance({ name: "Bedroom AC", kw: 1.4, hours: 3, window: "active_peak" }, base);
  check(
    '"Bedroom AC" (custom id) is recognised as an AC by name',
    applianceKindOf(bedroomAc) === "ac_inverter",
    `${bedroomAc.id} → ${applianceKindOf(bedroomAc)}`,
  );
  const expectedEn = `Trim Bedroom AC runtime by 1.0 hr/day during the ${PEAK} peak window.`;
  const expectedUr = `• Bedroom AC ko peak time (${PEAK}) mein rozana 1.0 ghanta kam chalayen.`;

  const plan = scenario('Test 5 — Custom "Bedroom AC" trimmed 3 h → 2 h', heroBill, [
    ...base,
    { ...bedroomAc, simulatedHoursPerDay: 2 },
  ]);
  if (plan) {
    check("trim tip uses the Bedroom AC name", plan.tips.includes(expectedEn), plan.tips.join(" | "));
    check("Roman Urdu trim tip uses the Bedroom AC name", plan.romanUrduMessage.includes(expectedUr));
    check("no stock 1.5-ton AC tip for the untouched default AC", countMatching(plan.tips, /1\.5-ton AC/) === 0);
  }

  const renamed = defaults().map((a) =>
    a.id === "ac_inverter" ? { ...a, name: "Bedroom AC", simulatedHoursPerDay: 2 } : a,
  );
  const renamedPlan = scenario('Test 5b — Default AC renamed "Bedroom AC" and trimmed', heroBill, renamed);
  if (renamedPlan) {
    check("renamed default uses its own name", renamedPlan.tips[0] === expectedEn, renamedPlan.tips[0] ?? "(missing)");
  }
}

// ---------------------------------------------------------------------------
// Test 6 — Microwave (preset and "Air Fryer" by name) moved out of peak
// ---------------------------------------------------------------------------
{
  const base = defaults();
  const microwave = createApplianceFromPreset("microwave_oven", base);
  const plan = scenario("Test 6 — Microwave moved to off-peak", heroBill, [...base, shifted(microwave, "off_peak")]);
  if (plan) {
    check(
      "microwave tip",
      plan.tips.includes("Cook or reheat with the microwave before 6:00 PM or after 10:00 PM."),
      plan.tips.join(" | "),
    );
    check(
      "Roman Urdu microwave tip",
      plan.romanUrduMessage.includes("• Microwave mein khana 6:00 PM se pehle ya 10:00 PM ke baad pakayen ya garam karein."),
    );
  }

  const fryer = createCustomAppliance({ name: "Air Fryer", kw: 1.5, hours: 0.5, window: "active_peak" }, base);
  check('"Air Fryer" is recognised as a microwave/oven', applianceKindOf(fryer) === "microwave_oven");
  const fryerPlan = scenario('Test 6b — Custom "Air Fryer" moved to solar hours', heroBill, [
    ...base,
    shifted(fryer, "solar_daytime"),
  ]);
  if (fryerPlan) {
    check(
      "microwave-kind tip names the Air Fryer",
      fryerPlan.tips.includes("Cook or reheat with the Air Fryer before 6:00 PM or after 10:00 PM."),
      fryerPlan.tips.join(" | "),
    );
  }
}

// ---------------------------------------------------------------------------
// Test 7 — Geyser moved out of peak
// ---------------------------------------------------------------------------
{
  const geyserInPeak = defaults().map((a) =>
    a.id === "electric_geyser" ? { ...a, baselineWindow: "active_peak" as const, simulatedWindow: "solar_daytime" as const } : a,
  );
  const plan = scenario("Test 7 — Geyser moved from peak to solar hours", heroBill, geyserInPeak);
  if (plan) {
    check(
      "geyser tip",
      plan.tips.includes("Heat water with the geyser during solar hours (11:00 AM – 3:00 PM) or early morning instead of peak evening hours."),
      plan.tips.join(" | "),
    );
    check("Roman Urdu geyser tip", plan.romanUrduMessage.includes("• Geyser se paani dopahar solar time (11:00 AM – 3:00 PM) mein"));
  }
}

// ---------------------------------------------------------------------------
// Test 8 — Defaults removed
// ---------------------------------------------------------------------------
const REMOVED_PATTERN = /motor|iron|istri|washing|washer|geyser/i;
{
  const onlyAc = defaults()
    .filter((a) => a.id === "ac_inverter")
    .map((a) => ({ ...a, simulatedHoursPerDay: 2 }));
  const plan = scenario("Test 8 — Motor, iron, washer and geyser removed; AC trimmed", heroBill, onlyAc);
  if (plan) {
    check("no tip mentions a removed appliance", countMatching(plan.tips, REMOVED_PATTERN) === 0, plan.tips.join(" | "));
    check("English message never mentions them", !REMOVED_PATTERN.test(plan.englishMessage));
    check("Roman Urdu message never mentions them", !REMOVED_PATTERN.test(plan.romanUrduMessage));
    check("heavy-load tip lists only the AC", plan.tips.includes(`Avoid running heavy loads (AC) during ${PEAK}.`), plan.tips.join(" | "));
  }

  const heater = createCustomAppliance({ name: "Heater", kw: 1.5, hours: 2, window: "active_peak" }, []);
  const customOnly = scenario('Test 8b — All defaults removed, only a custom "Heater" in peak', heroBill, [heater]);
  if (customOnly) {
    check("no tip mentions a removed appliance", countMatching(customOnly.tips, REMOVED_PATTERN) === 0, customOnly.tips.join(" | "));
    check("Roman Urdu message never mentions them", !REMOVED_PATTERN.test(customOnly.romanUrduMessage));
    check("heavy-load tip names the Heater", customOnly.tips.includes(`Avoid running heavy loads (Heater) during ${PEAK}.`));
  }
}

// ---------------------------------------------------------------------------
// Test 9 — Heavy-load tip reflects the household
// ---------------------------------------------------------------------------
{
  const plan = scenario("Test 9 — Untouched defaults, no battery", heroBill, defaults(), 0);
  if (plan) {
    check(
      "lists the heavy appliances still in peak, heaviest first",
      plan.tips[0] === `Avoid running heavy loads (AC, iron, motor, washer) during ${PEAK}.`,
      plan.tips[0] ?? "(missing)",
    );
    check(
      "Roman Urdu mirror",
      plan.romanUrduMessage.includes(`• Peak time (${PEAK}) mein bhaari cheezein (AC, istri, motor, washing machine) na chalayen.`),
    );
  }

  const base = defaults();
  const microwave = createApplianceFromPreset("microwave_oven", base);
  const heater = createCustomAppliance({ name: "Heater", kw: 1.5, hours: 2, window: "active_peak" }, [...base, microwave]);
  const crowded = scenario("Test 9b — Six heavy loads in peak (max 4 listed)", heroBill, [...base, microwave, heater], 0);
  if (crowded) {
    const heavyTip = crowded.tips.find((t) => t.startsWith("Avoid running heavy loads")) ?? "";
    const listed = /\(([^)]*)\)/.exec(heavyTip)?.[1].split(", ") ?? [];
    check("at most 4 appliances listed", listed.length === 4, heavyTip);
    check("heaviest listed first", listed[0] === "Heater", heavyTip);
  }
}

// ---------------------------------------------------------------------------
// Test 10 — Stress: many appliances, duplicates, odd data
// ---------------------------------------------------------------------------
{
  let all: ApplianceConfig[] = defaults();
  const extraKinds = ["fridge_freezer", "microwave_oven", "fan", "deep_freezer", "ac_inverter", "water_motor"] as const;
  for (const key of extraKinds) all = [...all, createApplianceFromPreset(key, all)];
  all = [
    ...all,
    createCustomAppliance({ name: "Heater", kw: 1.5, hours: 2, window: "active_peak" }, all),
    { ...createCustomAppliance({ name: "x", kw: 0.3, hours: 1, window: "active_peak" }, all), id: "weird_kind", name: "" },
  ];
  const everythingChanged = all.map((a) => ({
    ...a,
    baselineWindow: "active_peak" as const,
    simulatedWindow: "off_peak" as const,
    simulatedHoursPerDay: Math.max(0, a.baselineHoursPerDay - 0.5),
  }));
  const plan = scenario(`Test 10 — ${everythingChanged.length} appliances, all moved and trimmed`, heroBill, everythingChanged);
  if (plan) {
    check("capped at 5 tips", plan.tips.length === 5, `${plan.tips.length} tips`);
    check("battery tip kept despite many appliance tips", plan.tips[4]?.startsWith("Reserve the 5 kWh battery") === true, plan.tips[4] ?? "(missing)");
  }

  const tiny = defaults().map((a) => (a.id === "ac_inverter" ? { ...a, simulatedHoursPerDay: a.baselineHoursPerDay - 0.01 } : a));
  const tinyPlan = scenario("Test 10b — Negligible AC cut (0.01 h) gets no tip", heroBill, tiny);
  if (tinyPlan) check("no 0.0 hr/day tip", countMatching(tinyPlan.tips, /0\.0 hr\/day/) === 0, tinyPlan.tips.join(" | "));

  const nightAc = createCustomAppliance({ name: "Bedroom AC", kw: 1.2, hours: 6, window: "off_peak" }, []);
  const nightPlan = scenario("Test 10c — Night-time Bedroom AC trimmed (not a peak load)", wapdaBill, [
    { ...nightAc, simulatedHoursPerDay: 5 },
  ], 0);
  if (nightPlan) {
    check("generic cut tip, no peak-window claim", nightPlan.tips[0] === "Cut Bedroom AC use by 1.0 hr/day.", nightPlan.tips[0] ?? "(missing)");
  }
}

// ---------------------------------------------------------------------------
// Test 12 — Renamed instances of other kinds keep the phrasing with their own name
// ---------------------------------------------------------------------------
{
  const renamed = defaults().map((a): ApplianceConfig => {
    if (a.id === "water_motor") return { ...a, name: "roof pump", simulatedWindow: "solar_daytime" };
    if (a.id === "electric_iron") return { ...a, name: "Steam Iron", simulatedWindow: "off_peak" };
    if (a.id === "washing_machine") return { ...a, name: "Top Load Washer", simulatedWindow: "solar_daytime" };
    return a;
  });
  const plan = scenario("Test 12 — Renamed motor (lowercase), iron and washer moved out of peak", wapdaBill, renamed, 0);
  if (plan) {
    const expected = [
      "Run the Roof pump during solar hours (11:00 AM – 3:00 PM) instead of peak evening hours.",
      `Iron clothes with the Steam Iron outside the active peak window (${PEAK}).`,
      "Schedule Top Load Washer cycles in morning solar hours or after 10:00 PM.",
    ];
    check("tips use the appliances' own names", JSON.stringify(plan.tips) === JSON.stringify(expected), plan.tips.join(" | "));
    check(
      "Roman Urdu motor tip starts with the capitalised name",
      plan.romanUrduMessage.includes("• Roof pump dopahar solar time (11:00 AM – 3:00 PM) mein chalayen, shaam ke peak time mein nahi."),
    );
    check(
      "Roman Urdu iron tip uses the name",
      plan.romanUrduMessage.includes(`• Steam Iron se kapron ki istri peak time (${PEAK}) se pehle ya baad mein karein.`),
    );
  }
}

// ---------------------------------------------------------------------------
// Test 11 — 3–5 tips across bills, batteries and appliance lists
// ---------------------------------------------------------------------------
console.log("\nTest 11 — Tip count across bills × battery × lists");
{
  const lists: [string, ApplianceConfig[]][] = [
    ["empty", []],
    ["defaults", defaults()],
    ["hero", heroAppliances],
    ["only custom", [createCustomAppliance({ name: "Pump room light", kw: 0.1, hours: 5, window: "off_peak" }, [])]],
  ];
  for (const bill of SAMPLE_BILLS) {
    for (const battery of [0, 59, 60, 100]) {
      for (const [label, list] of lists) {
        const plan = buildPlan(bill, list, battery);
        const ok = !(plan instanceof Error) && plan.tips.length >= 3 && plan.tips.length <= 5;
        check(`${bill.id} / battery ${battery}% / ${label}`, ok, plan instanceof Error ? plan.message : `${plan.tips.length} tips`);
      }
    }
  }
}

console.log(failures === 0 ? "\nAll checks passed.\n" : `\n${failures} check(s) FAILED.\n`);
process.exit(failures === 0 ? 0 : 1);
