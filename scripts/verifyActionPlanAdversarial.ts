/**
 * Adversarial verification for the action-plan generator with dynamic appliance lists.
 * Deterministic: enumerated cases plus seeded pseudo-random add / remove / clone / edit
 * sequences (mulberry32 with fixed seeds; no Math.random).
 *
 * Run from the repo root: npx tsx scripts/verifyActionPlanAdversarial.ts   (exit 1 on failure)
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  APPLIANCE_PRESETS,
  applianceKindOf,
  cloneAppliance,
  createApplianceFromPreset,
  createCustomAppliance,
  getPreset,
  isStockApplianceName,
} from "../src/data/appliancePresets";
import { DEFAULT_APPLIANCES } from "../src/data/appliances";
import { SAMPLE_BILLS } from "../src/data/sampleBills";
import { generateActionPlan } from "../src/lib/actionPlanGenerator";
import { formatTime12h } from "../src/lib/format";
import { resolvePeakWindow, runBillSimulation } from "../src/lib/tariffEngine";
import type {
  ActionPlan,
  ApplianceConfig,
  AppliancePresetKey,
  BillData,
  SimulationResult,
  SlabCalcMode,
  SolarPolicyMode,
  UsageWindow,
} from "../src/types/bijli";

// ---------------------------------------------------------------------------
// Expected wording
// ---------------------------------------------------------------------------

const PEAK = "6:00 PM – 10:00 PM";
const CUSTOM_PEAK = "5:00 PM – 9:00 PM";
const SUMMER_PEAK = "6:30 PM – 10:30 PM";
const SOLAR = "11:00 AM – 3:00 PM";
const UR_DISCLAIMER =
  "Note: Yeh estimated energy savings hain; final bill taxes, FPA/QTA adjustments aur actual usage par depend karta hai.";
const EN_DISCLAIMER =
  "Note: These are estimated energy savings; the final bill depends on taxes, FPA/QTA adjustments and actual usage.";
const EN_HEADER = "*⚡ Bijli Bachat Plan: Our Household Routine*\n";
const UR_HEADER = "*⚡ Bijli Bachat Plan: Ghar ke liye*\n";

/** One tip in English and the Roman Urdu bullet expected in the same position. */
interface TipText {
  en: string;
  ur: string;
}

/** Hero-demo wording. Must stay identical to scripts/verifyActionPlan.ts (checked by the first case). */
const HERO = {
  acTrim: {
    en: `Trim 1.5-ton AC runtime by 1.0 hr/day during the ${PEAK} peak window.`,
    ur: `AC (1.5 ton) ko peak time (${PEAK}) mein rozana 1.0 ghanta kam chalayen.`,
  },
  motorSolar: {
    en: "Run the 1 HP water motor during solar hours (11:00 AM – 3:00 PM) instead of peak evening hours.",
    ur: "Paani ki motor (1 HP) dopahar solar time (11:00 AM – 3:00 PM) mein chalayen, shaam ke peak time mein nahi.",
  },
  iron: {
    en: `Iron clothes outside the active peak window (${PEAK}).`,
    ur: `Kapron ki istri peak time (${PEAK}) se pehle ya baad mein karein.`,
  },
  battery: {
    en: `Reserve the 5 kWh battery to power essential evening loads during ${PEAK}.`,
    ur: `5 kWh battery ko shaam ${PEAK} ke zaroori kaamon (pankhe, lights, fridge) ke liye bacha kar rakhein.`,
  },
} satisfies Record<string, TipText>;

/** Stock wording when a stock-named appliance leaves the peak for `window` (no hours cut). */
const STOCK_MOVE: Record<AppliancePresetKey, TipText & { window: UsageWindow }> = {
  ac_inverter: {
    window: "off_peak",
    en: "Pre-cool rooms with the AC before 6:00 PM, then switch to fans during the peak.",
    ur: "AC se kamre 6:00 PM se pehle thanday kar lein, phir peak time mein pankhe chalayen.",
  },
  water_motor: { window: "solar_daytime", ...HERO.motorSolar },
  electric_iron: { window: "solar_daytime", ...HERO.iron },
  washing_machine: {
    window: "solar_daytime",
    en: "Schedule washing machine cycles in morning solar hours or after 10:00 PM.",
    ur: "Washing machine subah ya dopahar solar time mein, ya 10:00 PM ke baad chalayen.",
  },
  electric_geyser: {
    window: "solar_daytime",
    en: `Heat water with the geyser during solar hours (${SOLAR}) or early morning instead of peak evening hours.`,
    ur: `Geyser se paani dopahar solar time (${SOLAR}) mein ya subah sawere garam karein, shaam ke peak time mein nahi.`,
  },
  microwave_oven: {
    window: "off_peak",
    en: "Cook or reheat with the microwave before 6:00 PM or after 10:00 PM.",
    ur: "Microwave mein khana 6:00 PM se pehle ya 10:00 PM ke baad pakayen ya garam karein.",
  },
  fridge_freezer: {
    window: "off_peak",
    en: "Move the Fridge / Freezer out of the evening peak to off-peak hours (late night or early morning).",
    ur: "Fridge / Freezer ko shaam ke peak se hata kar off-peak time (raat der se ya subah sawere) mein chalayen.",
  },
  deep_freezer: {
    window: "solar_daytime",
    en: `Move the Deep Freezer out of the evening peak to daytime solar hours (${SOLAR}).`,
    ur: `Deep Freezer ko shaam ke peak se hata kar dopahar ke solar time (${SOLAR}) mein chalayen.`,
  },
  fan: {
    window: "off_peak",
    en: "Move the Pedestal / Ceiling Fan out of the evening peak to off-peak hours (late night or early morning).",
    ur: "Pedestal / Ceiling Fan ko shaam ke peak se hata kar off-peak time (raat der se ya subah sawere) mein chalayen.",
  },
};

const HEAVY_FALLBACK: TipText = {
  en: `Avoid running heavy loads (iron, water motor, washing machine, geyser) during ${PEAK}.`,
  ur: `Peak time (${PEAK}) mein bhaari cheezein (istri, motor, washing machine, geyser) na chalayen.`,
};
const TANK_SOLAR: TipText = {
  en: `Fill the water tank and do laundry during solar hours (${SOLAR}) when your panels are producing.`,
  ur: `Tanki bharna aur kapre dhona dopahar solar time (${SOLAR}) mein karein jab panels bijli bana rahe hon.`,
};
const TANK_NO_SOLAR: TipText = {
  en: "Fill the water tank and do laundry in the daytime or late night, not in the evening.",
  ur: "Tanki bharna aur kapre dhona din mein ya raat der se karein, shaam ko nahi.",
};
const STANDBY: TipText = {
  en: "Switch off standby loads (TV, chargers, microwave) at the plug at night.",
  ur: "Raat ko TV, chargers aur microwave ka plug band kar dein (standby bijli bhi khaata hai).",
};
const slabTip = (units: number, limit: number): TipText => ({
  en: `Save about ${units} more unit${units === 1 ? "" : "s"} this month to drop below the ${limit}-unit slab.`,
  ur: `Is mahine taqreeban ${units} unit aur bachayen to bill ${limit}-unit slab se neeche aa jayega.`,
});

/** A stock-named appliance rendered with its raw name inside a kind template means stock detection failed. */
const STOCK_LEAKS: readonly string[] = [
  "Trim 1.5-Ton Inverter AC runtime",
  "Trim 1.5-Ton Inverter AC (Evening) runtime",
  "Pre-cool rooms with the 1.5-Ton Inverter AC before",
  "Pre-cool rooms with the 1.5-Ton Inverter AC (Evening) before",
  "Run the 1 HP Water Motor during",
  "Run the 1 HP Water Motor after",
  "Iron clothes with the Electric Iron outside",
  "Schedule Washing Machine cycles",
  "Heat water with the Electric Geyser / Heating Rod during",
  "Cook or reheat with the Microwave / Oven before",
];
const GENERAL_PREFIXES: readonly string[] = [
  "Avoid running heavy loads",
  "Fill the water tank",
  "Save about",
  "Switch off standby loads",
  "Reserve the ",
];
const BAD_TOKENS: readonly string[] = ["undefined", "NaN", "null", "[object", "Infinity"];
/** Same pattern as Test 8 in scripts/verifyActionPlan.ts. */
const REMOVED_PATTERN = /motor|iron|istri|washing|washer|geyser/i;
const REMOVED_KINDS: ReadonlySet<string> = new Set(["water_motor", "electric_iron", "washing_machine", "electric_geyser"]);

// ---------------------------------------------------------------------------
// Bills and appliance lists
// ---------------------------------------------------------------------------

const heroBill = SAMPLE_BILLS[0];
const wapdaBill = SAMPLE_BILLS[1];
const wapdaCustomPeak: BillData = { ...wapdaBill, id: "wapda_custom_peak", customPeakStart: "17:00", customPeakEnd: "21:00" };
const keSummer: BillData = { ...heroBill, id: "ke_summer", season: "summer" };
const heroNoBattery: BillData = { ...heroBill, id: "ke_no_battery", batteryCapacityKwh: 0 };
const wapdaBattery: BillData = { ...wapdaBill, id: "wapda_battery_7_5", batteryCapacityKwh: 7.5 };
/** WAPDA bill with `total` net units (no solar, no battery). */
const unitsBill = (total: number): BillData => ({
  ...wapdaBill,
  id: `wapda_${total}_units`,
  unitsConsumedTotal: total,
  unitsPeak: Math.round(total / 3),
  unitsOffPeak: total - Math.round(total / 3),
});
const RANDOM_BILLS: readonly BillData[] = [
  heroBill,
  wapdaBill,
  wapdaCustomPeak,
  keSummer,
  heroNoBattery,
  wapdaBattery,
  unitsBill(460),
  unitsBill(401),
  unitsBill(80),
];

const PRESET_KEYS: readonly AppliancePresetKey[] = APPLIANCE_PRESETS.map((p) => p.key);
const WINDOWS: readonly UsageWindow[] = ["solar_daytime", "off_peak", "active_peak"];

const defaults = (): ApplianceConfig[] => DEFAULT_APPLIANCES.map((a) => ({ ...a }));

function byId(list: readonly ApplianceConfig[], id: string): ApplianceConfig {
  const found = list.find((a) => a.id === id);
  if (!found) throw new Error(`Test setup: missing appliance "${id}"`);
  return found;
}

/** Same changes as the hero demo in scripts/verifyActionPlan.ts. */
function heroAppliances(): ApplianceConfig[] {
  return defaults().map((a): ApplianceConfig => {
    if (a.id === "water_motor" || a.id === "electric_iron") return { ...a, simulatedWindow: "solar_daytime" };
    if (a.id === "ac_inverter") return { ...a, simulatedHoursPerDay: 2 };
    return a;
  });
}

const capitalizeFirst = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

// ---------------------------------------------------------------------------
// Plan building and invariants
// ---------------------------------------------------------------------------

interface Built {
  plan: ActionPlan;
  result: SimulationResult;
}

interface RunOptions {
  policy?: SolarPolicyMode;
  mode?: SlabCalcMode;
}

function build(bill: BillData, appliances: readonly ApplianceConfig[], battery: number, options: RunOptions = {}): Built {
  const list = appliances.map((a) => ({ ...a }));
  const result = runBillSimulation({
    bill,
    appliances: list,
    solarPolicy: options.policy ?? "self_consumption",
    slabCalcMode: options.mode ?? "marginal_rate",
    batteryPeakAllocationPercent: battery,
  });
  const snapshot = JSON.stringify(list);
  const plan = generateActionPlan(bill, list, result, battery);
  if (JSON.stringify(list) !== snapshot) throw new Error("generateActionPlan mutated its appliance list");
  if (JSON.stringify(generateActionPlan(bill, list, result, battery)) !== JSON.stringify(plan)) {
    throw new Error("generateActionPlan is not deterministic");
  }
  return { plan, result };
}

const bulletsOf = (message: string): string[] =>
  message
    .split("\n")
    .filter((line) => line.startsWith("• "))
    .map((line) => line.slice(2));

function peakRangeOf(bill: BillData): string {
  const window = resolvePeakWindow(bill);
  return `${formatTime12h(window.start)} – ${formatTime12h(window.end)}`;
}

/** Checks every plan must pass, whatever the input. */
function invariantProblems(bill: BillData, battery: number, { plan, result }: Built): string[] {
  const problems: string[] = [];
  const { tips, englishMessage, romanUrduMessage } = plan;
  const enBullets = bulletsOf(englishMessage);
  const urBullets = bulletsOf(romanUrduMessage);
  const shown = JSON.stringify(tips);

  if (tips.length < 3 || tips.length > 5) problems.push(`expected 3–5 tips, got ${tips.length}: ${shown}`);
  if (new Set(tips).size !== tips.length) problems.push(`duplicate tips: ${shown}`);
  else if (new Set(tips.map((t) => t.toLowerCase())).size !== tips.length) {
    problems.push(`tips that differ only in letter case: ${shown}`);
  }
  if (new Set(urBullets.map((b) => b.toLowerCase())).size !== urBullets.length) {
    problems.push(`duplicate Roman Urdu bullets: ${JSON.stringify(urBullets)}`);
  }
  for (const token of BAD_TOKENS) {
    if ([...tips, englishMessage, romanUrduMessage].some((text) => text.includes(token))) {
      problems.push(`output contains "${token}"`);
    }
  }
  if (urBullets.length !== tips.length) {
    problems.push(`Roman Urdu message has ${urBullets.length} bullets for ${tips.length} tips`);
  }
  if (enBullets.length !== tips.length || enBullets.some((b, i) => b !== tips[i])) {
    problems.push(`English bullets ${JSON.stringify(enBullets)} differ from the tips ${shown}`);
  }
  for (const tip of tips) {
    if (tip !== tip.trim() || /\s{2}|[^\S ]/.test(tip)) problems.push(`stray whitespace in tip: ${JSON.stringify(tip)}`);
    if (!tip.endsWith(".")) problems.push(`tip without a final period: ${tip}`);
    if (/\s#\d+(?=$|[\s.,)])/.test(tip)) problems.push(`instance marker left in tip: ${tip}`);
  }
  for (const bullet of urBullets) {
    if (bullet !== bullet.trim() || /\s{2}|[^\S ]/.test(bullet)) {
      problems.push(`stray whitespace in Roman Urdu bullet: ${JSON.stringify(bullet)}`);
    }
    if (/^[a-z]/.test(bullet)) problems.push(`Roman Urdu bullet starts in lower case: ${bullet}`);
  }
  if (!englishMessage.startsWith(EN_HEADER)) problems.push("English header missing");
  if (!romanUrduMessage.startsWith(UR_HEADER)) problems.push("Roman Urdu header missing");
  if (!englishMessage.includes(EN_DISCLAIMER)) problems.push("English disclaimer missing");
  if (!romanUrduMessage.includes(UR_DISCLAIMER)) problems.push("Roman Urdu disclaimer missing");

  const peak = peakRangeOf(bill);
  if (!englishMessage.includes(`*peak window is ${peak}*`)) problems.push(`English message lacks the peak window ${peak}`);
  if (!romanUrduMessage.includes(`*peak time ${peak}*`)) problems.push(`Roman Urdu message lacks the peak window ${peak}`);
  if (peak !== PEAK) {
    for (const stale of ["6:00 PM", "10:00 PM"]) {
      if (englishMessage.includes(stale) || romanUrduMessage.includes(stale)) {
        problems.push(`default peak time "${stale}" printed although the peak is ${peak}`);
      }
    }
  }

  const likely = result.monthlyEnergySavingsRange.likely;
  const savingsShown = likely > 0;
  const enRange = englishMessage.includes("Estimated savings: *Rs. ");
  const enZero = englishMessage.includes("The simulator shows no savings yet.");
  const urRange = romanUrduMessage.includes("Andaza: is routine se har mahine taqreeban *Rs. ");
  const urZero = romanUrduMessage.includes("Abhi simulator mein bachat zero hai.");
  if (enRange !== savingsShown || enZero === savingsShown) problems.push(`English savings line wrong for likely = ${likely}`);
  if (urRange !== savingsShown || urZero === savingsShown) problems.push(`Roman Urdu savings line wrong for likely = ${likely}`);

  const expectBattery = bill.batteryCapacityKwh > 0 && battery >= 60;
  const batteryTips = tips.filter((t) => t.startsWith("Reserve the ")).length;
  if (batteryTips !== (expectBattery ? 1 : 0)) {
    problems.push(`expected ${expectBattery ? 1 : 0} battery tip(s), got ${batteryTips}: ${shown}`);
  }
  for (const leak of STOCK_LEAKS) {
    if (tips.some((t) => t.startsWith(leak))) problems.push(`stock appliance lost its stock wording: "${leak}…"`);
  }
  return problems;
}

type Extra = (plan: ActionPlan, result: SimulationResult) => string[];

/** Builds a plan, applies the invariants plus `extra`, and labels every problem. Never throws. */
function planCheck(
  label: string,
  bill: BillData,
  list: readonly ApplianceConfig[],
  battery: number,
  extra?: Extra,
  options?: RunOptions,
): string[] {
  let problems: string[];
  try {
    const built = build(bill, list, battery, options);
    problems = [...invariantProblems(bill, battery, built), ...(extra ? extra(built.plan, built.result) : [])];
  } catch (err) {
    problems = [`threw: ${err instanceof Error ? err.message : String(err)}`];
  }
  return problems.map((p) => `[${label}] ${p}`);
}

const countOf = (items: readonly string[], value: string): number => items.filter((i) => i === value).length;
const applianceTipsOf = (plan: ActionPlan): string[] =>
  plan.tips.filter((t) => !GENERAL_PREFIXES.some((prefix) => t.startsWith(prefix)));

/** The tip appears exactly once, with `ur` as the Roman Urdu bullet in the same position. */
function expectTip(plan: ActionPlan, text: TipText): string[] {
  const n = countOf(plan.tips, text.en);
  if (n !== 1) return [`expected once (found ${n}): "${text.en}" in ${JSON.stringify(plan.tips)}`];
  const ur = bulletsOf(plan.romanUrduMessage)[plan.tips.indexOf(text.en)] ?? "(missing)";
  return ur === text.ur ? [] : [`Roman Urdu for "${text.en}" is "${ur}", expected "${text.ur}"`];
}

/** Exactly these tips, in this order, in both languages. */
function expectTips(plan: ActionPlan, expected: readonly TipText[]): string[] {
  const got = JSON.stringify(plan.tips);
  const want = JSON.stringify(expected.map((t) => t.en));
  if (got !== want) return [`tips ${got}, expected ${want}`];
  return expected.flatMap((t) => expectTip(plan, t));
}

function expectApplianceTips(plan: ActionPlan, expected: readonly string[]): string[] {
  const got = applianceTipsOf(plan);
  return JSON.stringify(got) === JSON.stringify(expected)
    ? []
    : [`appliance tips ${JSON.stringify(got)}, expected ${JSON.stringify(expected)}`];
}

/** The heavy-load tip lists no appliance twice (case-insensitive) and both languages list as many. */
function heavyListProblems(plan: ActionPlan): string[] {
  const i = plan.tips.findIndex((t) => t.startsWith("Avoid running heavy loads"));
  if (i < 0) return [`no heavy-load tip in ${JSON.stringify(plan.tips)}`];
  const en = /^Avoid running heavy loads \((.*)\) during /.exec(plan.tips[i])?.[1];
  const ur = /^Peak time \([^)]*\) mein bhaari cheezein \((.*)\) na chalayen\.$/.exec(bulletsOf(plan.romanUrduMessage)[i] ?? "")?.[1];
  if (en === undefined || ur === undefined) return [`cannot parse heavy-load tip: ${plan.tips[i]}`];
  const problems: string[] = [];
  for (const [language, listed] of [
    ["English", en],
    ["Roman Urdu", ur],
  ] as const) {
    const items = listed.split(", ").map((s) => s.toLowerCase());
    if (new Set(items).size !== items.length) problems.push(`${language} heavy-load list repeats an appliance: (${listed})`);
  }
  if (en.split(", ").length !== ur.split(", ").length) problems.push(`heavy-load lists differ: (${en}) vs (${ur})`);
  return problems;
}

/** No tip or message mentions motor/iron/washer/geyser when the household has none. */
function removedProblems(list: readonly ApplianceConfig[], plan: ActionPlan): string[] {
  const hasThem = list.some((a) => REMOVED_KINDS.has(applianceKindOf(a)) || REMOVED_PATTERN.test(a.name));
  if (list.length === 0 || hasThem) return [];
  return [plan.englishMessage, plan.romanUrduMessage].some((m) => REMOVED_PATTERN.test(m))
    ? [`mentions an appliance the household does not have: ${JSON.stringify(plan.tips)}`]
    : [];
}

// ---------------------------------------------------------------------------
// Case runner
// ---------------------------------------------------------------------------

let passedCases = 0;
let failedCases = 0;

function runCase(title: string, body: () => string[]): void {
  let problems: string[];
  try {
    problems = body();
  } catch (err) {
    problems = [`case threw: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`];
  }
  if (problems.length === 0) {
    passedCases += 1;
    console.log(`PASS  ${title}`);
    return;
  }
  failedCases += 1;
  console.log(`FAIL  ${title}`);
  for (const p of problems.slice(0, 10)) console.log(`        - ${p}`);
  if (problems.length > 10) console.log(`        … and ${problems.length - 10} more`);
}

// ---------------------------------------------------------------------------
// Cases
// ---------------------------------------------------------------------------

runCase("Hero expectations here match scripts/verifyActionPlan.ts", () => {
  const path = resolve(process.cwd(), "scripts", "verifyActionPlan.ts");
  let source: string;
  try {
    source = readFileSync(path, "utf8");
  } catch {
    return [`cannot read ${path} (run from the repo root)`];
  }
  const placeholder = ["$", "{PEAK}"].join("");
  return Object.values(HERO)
    .flatMap((t) => [t.en, t.ur])
    .filter((text) => !source.includes(text.split(PEAK).join(placeholder)))
    .map((text) => `not found in verifyActionPlan.ts: ${text}`);
});

runCase("Hero demo: exactly the 4 hero tips, in order, in both languages", () =>
  planCheck("hero bill 90%", heroBill, heroAppliances(), 90, (plan) =>
    expectTips(plan, [HERO.acTrim, HERO.motorSolar, HERO.iron, HERO.battery]),
  ),
);

// Duplicates of every preset: every stock-named instance keeps the stock wording; same change → one tip.
for (const key of PRESET_KEYS) {
  runCase(`Duplicates of ${key}: default + 3 presets + clone keep the stock wording, merged into one tip`, () => {
    let list = defaults();
    for (let i = 0; i < 3; i += 1) list = [...list, createApplianceFromPreset(key, list)];
    const first = list.find((a) => applianceKindOf(a) === key);
    if (first) list = [...list, cloneAppliance(first, list)];
    const instances = list.filter((a) => applianceKindOf(a) === key);
    const problems = instances
      .filter((a) => !isStockApplianceName(a))
      .map((a) => `"${a.name}" (${a.id}) is not detected as a stock name`);
    if (instances.length < 4) problems.push(`expected at least 4 instances, got ${instances.length}`);

    const expected: TipText = key === "ac_inverter" ? HERO.acTrim : STOCK_MOVE[key];
    const changed = list.map((a): ApplianceConfig => {
      if (applianceKindOf(a) !== key) return a;
      return key === "ac_inverter"
        ? { ...a, simulatedHoursPerDay: a.baselineHoursPerDay - 1 }
        : { ...a, baselineWindow: "active_peak", simulatedWindow: STOCK_MOVE[key].window };
    });
    problems.push(
      ...planCheck("hero bill 90%", heroBill, changed, 90, (plan) => [
        ...expectApplianceTips(plan, [expected.en]),
        ...expectTip(plan, expected),
        ...expectTip(plan, HERO.battery),
      ]),
    );
    return problems;
  });
}

// Every kind moved between every window pair, stock-named and renamed.
for (const key of PRESET_KEYS) {
  runCase(`${key}: moved between every window pair (stock name and renamed)`, () => {
    const problems: string[] = [];
    for (const from of WINDOWS) {
      for (const to of WINDOWS) {
        for (const renamed of [false, true]) {
          const created = createApplianceFromPreset(key, [], { window: from });
          const a: ApplianceConfig = { ...created, name: renamed ? "Guest room unit" : created.name, simulatedWindow: to };
          const outOfPeak = from === "active_peak" && to !== "active_peak";
          const label = `${from} → ${to}${renamed ? ", renamed" : ""}`;
          const bill = renamed ? wapdaCustomPeak : heroBill;
          problems.push(
            ...planCheck(label, bill, [a], renamed ? 0 : 90, (plan) => {
              const own = applianceTipsOf(plan);
              const out: string[] = [];
              if (own.length !== (outOfPeak ? 1 : 0)) {
                out.push(`expected ${outOfPeak ? 1 : 0} appliance tip(s), got ${JSON.stringify(own)}`);
              }
              if (renamed && own.some((t) => !t.includes("Guest room unit"))) out.push(`tip lacks the own name: ${JSON.stringify(own)}`);
              if (!renamed && outOfPeak && to === STOCK_MOVE[key].window) out.push(...expectTip(plan, STOCK_MOVE[key]));
              return out;
            }),
          );
        }
      }
    }
    return problems;
  });
}

// Hours cut on every kind.
for (const key of PRESET_KEYS) {
  runCase(`${key}: hours cut (peak, off-peak, to zero, negligible, renamed, cut + moved)`, () => {
    const presetName = getPreset(key).name;
    const make = (window: UsageWindow, hours: number, simHours: number, simWindow: UsageWindow = window, name?: string) => {
      const a = createApplianceFromPreset(key, [], { window, hours });
      return { ...a, name: name ?? a.name, simulatedHoursPerDay: simHours, simulatedWindow: simWindow };
    };
    const peakCut =
      key === "ac_inverter"
        ? `Trim 1.5-ton AC runtime by 0.5 hr/day during the ${PEAK} peak window.`
        : `Cut ${presetName} use by 0.5 hr/day.`;
    return [
      ...planCheck("peak 2 → 1.5 h", heroBill, [make("active_peak", 2, 1.5)], 0, (plan) => expectApplianceTips(plan, [peakCut])),
      ...planCheck("off-peak 2 → 1.5 h", wapdaBill, [make("off_peak", 2, 1.5)], 0, (plan) =>
        expectApplianceTips(plan, [`Cut ${presetName} use by 0.5 hr/day.`]),
      ),
      ...planCheck("solar 2 → 0 h", heroBill, [make("solar_daytime", 2, 0)], 100, (plan) =>
        expectApplianceTips(plan, [`Cut ${presetName} use by 2.0 hr/day.`]),
      ),
      ...planCheck("negligible 0.01 h cut", heroBill, [make("active_peak", 2, 1.99)], 0, (plan) => expectApplianceTips(plan, [])),
      ...planCheck("renamed, peak 2 → 1 h", wapdaCustomPeak, [make("active_peak", 2, 1, "active_peak", "spare unit")], 0, (plan) => {
        const own = applianceTipsOf(plan);
        return own.length === 1 && own[0].includes("Spare unit") && own[0].includes("1.0 hr/day")
          ? []
          : [`expected one "Spare unit … 1.0 hr/day" tip, got ${JSON.stringify(own)}`];
      }),
      ...planCheck("cut + moved out of peak", heroBill, [make("active_peak", 2, 1, "off_peak")], 90, (plan) => {
        const own = applianceTipsOf(plan);
        const want = key === "ac_inverter" ? 2 : 1;
        return own.length === want ? [] : [`expected ${want} appliance tip(s), got ${JSON.stringify(own)}`];
      }),
    ];
  });
}

runCase("Custom names containing preset words use their own name, never the stock wording", () => {
  const names = [
    "Iron Man lamp",
    "Fan heater",
    "AC adapter charger",
    "Pump room light",
    "Deep freezer for the shop",
    "Water heater",
    "Air fryer",
    "Laundry dryer",
    "Fridge in garage",
    "Motorbike charger",
    "Rod light",
    "Press machine",
    "Oven toaster",
    "Split AC guest room",
    "pankha (roof)",
  ];
  const stockTexts = Object.values(STOCK_MOVE).map((s) => s.en);
  return names.flatMap((name) => {
    const base = defaults();
    const a = createCustomAppliance({ name, kw: 1.5, hours: 1, window: "active_peak" }, base);
    return planCheck(name, heroBill, [...base, { ...a, simulatedWindow: "off_peak" }], 0, (plan) => {
      const own = applianceTipsOf(plan);
      const out: string[] = [];
      if (own.length !== 1 || !own[0].includes(a.name)) out.push(`expected one tip naming "${a.name}", got ${JSON.stringify(own)}`);
      const i = own.length === 1 ? plan.tips.indexOf(own[0]) : -1;
      if (i >= 0 && !(bulletsOf(plan.romanUrduMessage)[i] ?? "").includes(a.name)) out.push(`Roman Urdu bullet lacks "${a.name}"`);
      if (plan.tips.some((t) => stockTexts.includes(t))) out.push(`stock wording used for a custom name: ${JSON.stringify(plan.tips)}`);
      return out;
    });
  });
});

runCase("Custom appliances created with a stock name get the stock (hero) wording", () => {
  const motor = createCustomAppliance({ name: "1 HP Water Motor", kw: 0.75, hours: 1, window: "active_peak" }, []);
  const iron = createCustomAppliance({ name: "Electric Iron", kw: 1.2, hours: 0.75, window: "active_peak" }, [motor]);
  const ac = createCustomAppliance({ name: "1.5-Ton Inverter AC", kw: 1.4, hours: 3, window: "active_peak" }, [motor, iron]);
  const problems = [motor, iron, ac].filter((a) => !isStockApplianceName(a)).map((a) => `"${a.name}" is not a stock name`);
  const list: ApplianceConfig[] = [
    { ...ac, simulatedHoursPerDay: 2 },
    { ...motor, simulatedWindow: "solar_daytime" },
    { ...iron, simulatedWindow: "solar_daytime" },
  ];
  problems.push(
    ...planCheck("hero bill 90%", heroBill, list, 90, (plan) =>
      expectTips(plan, [HERO.acTrim, HERO.motorSolar, HERO.iron, HERO.battery]),
    ),
  );
  return problems;
});

const SPECIAL_NAMES: readonly string[] = [
  `Mom's "special" heater`,
  "Heater <b>bold</b> & co",
  "Café ☕ machine",
  "*Bold* _italic_ ~strike~",
  "$1 $& \\d+ (regex) [chars] {x}",
  "100% heater",
  "🔥 heater",
  "Heater, big (2 kW)",
  "C:\\path\\heater",
  "Ünïcödé çhärs",
  "'single' `backtick`",
];

runCase("Names with special characters and quotes (custom and renamed defaults)", () =>
  SPECIAL_NAMES.flatMap((name) => {
    const base = defaults();
    const custom = createCustomAppliance({ name, kw: 1.5, hours: 1, window: "active_peak" }, base);
    const renamed = base.map((a): ApplianceConfig => (a.id === "water_motor" ? { ...a, name, simulatedWindow: "solar_daytime" } : a));
    const shownName = capitalizeFirst(name);
    const names = (expected: string) => (plan: ActionPlan) =>
      applianceTipsOf(plan).some((t) => t.includes(expected)) ? [] : [`no tip names "${expected}": ${JSON.stringify(plan.tips)}`];
    return [
      ...planCheck(`custom ${name}`, heroBill, [...base, { ...custom, simulatedWindow: "off_peak" }], 90, names(custom.name)),
      ...planCheck(`renamed motor ${name}`, wapdaBill, renamed, 0, names(shownName)),
    ];
  }),
);

runCase("Names with newlines, tabs and padding never break the one-bullet-per-tip layout", () => {
  const names = ["Heater\n• injected line", "Tab\tseparated\tname", "  padded   inner   spaces  ", "Line\r\nbreak", "Para\u2028sep", "\n\nleading"];
  return names.flatMap((name) => {
    const list = defaults().map((a): ApplianceConfig => {
      if (a.id === "water_motor") return { ...a, name, simulatedWindow: "solar_daytime" };
      if (a.id === "ac_inverter") return { ...a, name: `${name} AC` };
      return a;
    });
    const clean = capitalizeFirst(name.replace(/\s+/g, " ").trim());
    return planCheck(JSON.stringify(name), wapdaBill, list, 0, (plan) =>
      plan.tips.some((t) => t.includes(clean)) ? [] : [`no tip names "${clean}": ${JSON.stringify(plan.tips)}`],
    );
  });
});

runCase("Very long names (300 and 5000 characters)", () =>
  ["Very long appliance name ".repeat(12).trim(), "X".repeat(5000)].flatMap((name) => {
    const base = defaults();
    const custom = createCustomAppliance({ name, kw: 2, hours: 2, window: "active_peak" }, base);
    const renamed = base.map((a): ApplianceConfig => (a.id === "ac_inverter" ? { ...a, name, simulatedHoursPerDay: 1 } : a));
    return [
      ...planCheck(`custom ${name.length} chars`, heroBill, [...base, { ...custom, simulatedWindow: "off_peak" }], 0, (plan) =>
        plan.tips.some((t) => t.includes(custom.name)) ? [] : ["long custom name missing from the tips"],
      ),
      ...planCheck(`custom ${name.length} chars in peak (heavy list)`, wapdaBill, [custom], 0, heavyListProblems),
      ...planCheck(`renamed AC ${name.length} chars`, heroBill, renamed, 90, (plan) =>
        plan.tips.some((t) => t.startsWith(`Trim ${name} runtime by 2.0 hr/day`)) ? [] : ["long renamed AC missing from the tips"],
      ),
    ];
  }),
);

runCase("Blank / whitespace-only names: preset kinds keep the stock wording, custom reads 'Custom appliance'", () => {
  const problems: string[] = [];
  for (const key of PRESET_KEYS) {
    for (const blank of ["", "   ", "\n\t"]) {
      const a = createApplianceFromPreset(key, [], { window: "active_peak" });
      const moved: ApplianceConfig = { ...a, name: blank, simulatedWindow: STOCK_MOVE[key].window };
      problems.push(...planCheck(`${key} named ${JSON.stringify(blank)}`, heroBill, [moved], 0, (plan) => expectTip(plan, STOCK_MOVE[key])));
    }
  }
  const custom = createCustomAppliance({ name: "x", kw: 1, hours: 1, window: "active_peak" }, []);
  problems.push(
    ...planCheck("custom named '  '", heroBill, [{ ...custom, name: "  ", simulatedWindow: "off_peak" }], 0, (plan) =>
      expectApplianceTips(plan, ["Move the Custom appliance out of the evening peak to off-peak hours (late night or early morning)."]),
    ),
  );
  return problems;
});

runCase("Stress: 3 copies of every preset, clones of everything and tricky customs, all moved + trimmed", () => {
  let list = defaults();
  for (const key of PRESET_KEYS) for (let i = 0; i < 3; i += 1) list = [...list, createApplianceFromPreset(key, list)];
  for (const a of [...list]) list = [...list, cloneAppliance(a, list)];
  for (const name of [...SPECIAL_NAMES, "Heater", "Geyser", "Washing machine", "Microwave", "AC", ""]) {
    list = [...list, createCustomAppliance({ name, kw: 1, hours: 2, window: "active_peak" }, list)];
  }
  const changed = list.map(
    (a): ApplianceConfig => ({
      ...a,
      baselineWindow: "active_peak",
      simulatedWindow: "off_peak",
      simulatedHoursPerDay: Math.max(0, a.baselineHoursPerDay - 0.5),
    }),
  );
  const ids = new Set(list.map((a) => a.id));
  return [
    ...(ids.size === list.length ? [] : ["duplicate appliance ids from the helpers"]),
    ...planCheck(`hero bill 90%, ${changed.length} appliances`, heroBill, changed, 90, (plan) =>
      plan.tips.length === 5 && plan.tips[4] === HERO.battery.en ? [] : [`expected 5 tips ending with the battery tip: ${JSON.stringify(plan.tips)}`],
    ),
    ...planCheck("WAPDA custom peak 0%", wapdaCustomPeak, changed, 0, (plan) =>
      plan.tips.length === 5 ? [] : [`expected 5 tips, got ${plan.tips.length}`],
    ),
  ];
});

runCase("Stock and look-alike custom names (Geyser, Washing machine, Microwave) give one tip each", () => {
  let list = defaults().map((a): ApplianceConfig => (a.id === "electric_geyser" ? { ...a, baselineWindow: "active_peak" } : a));
  list = [...list, createCustomAppliance({ name: "Geyser", kw: 2, hours: 1, window: "active_peak" }, list)];
  list = [...list, createCustomAppliance({ name: "Washing machine", kw: 0.5, hours: 0.5, window: "active_peak" }, list)];
  list = [...list, createApplianceFromPreset("microwave_oven", list)];
  list = [...list, createCustomAppliance({ name: "Microwave", kw: 1.2, hours: 0.3, window: "active_peak" }, list)];
  const renamedGeyser: ApplianceConfig = { ...createApplianceFromPreset("electric_geyser", list, { window: "active_peak" }), name: "GEYSER" };
  list = [...list, renamedGeyser];
  const moved = list.map((a): ApplianceConfig => {
    const kind = applianceKindOf(a);
    if (kind === "electric_geyser" || kind === "washing_machine") return { ...a, simulatedWindow: "solar_daytime" };
    if (kind === "microwave_oven") return { ...a, simulatedWindow: "off_peak" };
    return a;
  });
  return planCheck("hero bill 0%", heroBill, moved, 0, (plan) =>
    expectTips(plan, [STOCK_MOVE.washing_machine, STOCK_MOVE.electric_geyser, STOCK_MOVE.microwave_oven]),
  );
});

runCase("Heavy-load list never repeats an appliance under another letter case or language", () => {
  let list = defaults().filter((a) => a.id === "ac_inverter" || a.id === "washing_machine");
  list = [...list, createCustomAppliance({ name: "Washer", kw: 0.6, hours: 1, window: "active_peak" }, list)];
  list = [...list, createCustomAppliance({ name: "AC", kw: 1.4, hours: 2, window: "active_peak" }, list)];
  list = [...list, createCustomAppliance({ name: "Istri", kw: 1.1, hours: 1, window: "active_peak" }, list)];
  list = [...list, createApplianceFromPreset("electric_iron", list)];
  return planCheck("WAPDA 0%", wapdaBill, list, 0, heavyListProblems);
});

runCase("Removed defaults are never mentioned, even when nothing heavy is left in the peak", () => {
  const acOnly = defaults().filter((a) => a.id === "ac_inverter");
  const scenarios: [string, ApplianceConfig[]][] = [
    ["AC trimmed, still in peak", acOnly.map((a) => ({ ...a, simulatedHoursPerDay: 2 }))],
    ["AC moved to off-peak", acOnly.map((a) => ({ ...a, simulatedWindow: "off_peak" as const }))],
    ["AC cut to 0 h", acOnly.map((a) => ({ ...a, simulatedHoursPerDay: 0 }))],
    ["fridge and fan only", [createApplianceFromPreset("fridge_freezer", []), createApplianceFromPreset("fan", [])]],
    ["light custom load only", [createCustomAppliance({ name: "Night lamp", kw: 0.05, hours: 8, window: "off_peak" }, [])]],
  ];
  return scenarios.flatMap(([label, list]) =>
    [heroBill, wapdaCustomPeak].flatMap((bill) =>
      planCheck(`${label} / ${bill.id}`, bill, list, 0, (plan) => removedProblems(list, plan)),
    ),
  );
});

runCase("Empty list with battery (hero bill 90%)", () =>
  planCheck("hero 90%", heroBill, [], 90, (plan) => expectTips(plan, [HERO.battery, HEAVY_FALLBACK, TANK_SOLAR])),
);

runCase("Empty list without battery: stock fallback + slab tip (hero 0%, no-battery 100%, WAPDA 0%/100%)", () => [
  ...planCheck("hero 0%", heroBill, [], 0, (plan) => expectTips(plan, [HEAVY_FALLBACK, TANK_SOLAR, slabTip(40, 600)])),
  ...planCheck("hero capacity 0, 100%", heroNoBattery, [], 100, (plan) =>
    expectTips(plan, [HEAVY_FALLBACK, TANK_SOLAR, slabTip(40, 600)]),
  ),
  ...planCheck("WAPDA 0%", wapdaBill, [], 0, (plan) => expectTips(plan, [HEAVY_FALLBACK, TANK_NO_SOLAR, slabTip(35, 400)])),
  ...planCheck("WAPDA 100%", wapdaBill, [], 100, (plan) => expectTips(plan, [HEAVY_FALLBACK, TANK_NO_SOLAR, slabTip(35, 400)])),
]);

runCase("Battery tip: allocation 59 / 60 / 100 × capacity 0 / 5 / 7.5", () => {
  const problems: string[] = [];
  const lists: [string, ApplianceConfig[]][] = [
    ["hero", heroAppliances()],
    ["empty", []],
  ];
  for (const bill of [heroBill, heroNoBattery, wapdaBattery, wapdaBill]) {
    for (const battery of [59, 60, 100]) {
      for (const [label, list] of lists) {
        const expectBattery = bill.batteryCapacityKwh > 0 && battery >= 60;
        const peak = peakRangeOf(bill);
        const tip: TipText = {
          en: `Reserve the ${bill.batteryCapacityKwh} kWh battery to power essential evening loads during ${peak}.`,
          ur: `${bill.batteryCapacityKwh} kWh battery ko shaam ${peak} ke zaroori kaamon (pankhe, lights, fridge) ke liye bacha kar rakhein.`,
        };
        problems.push(
          ...planCheck(`${bill.id} ${battery}% ${label}`, bill, list, battery, (plan) =>
            expectBattery ? expectTip(plan, tip) : plan.tips.every((t) => t !== tip.en) ? [] : ["unexpected battery tip"],
          ),
        );
      }
    }
  }
  return problems;
});

runCase("WAPDA bill with custom peak 17:00–21:00 prints only the custom window", () => {
  const motorOffPeak = heroAppliances().map((a): ApplianceConfig => (a.id === "water_motor" ? { ...a, simulatedWindow: "off_peak" } : a));
  const microwave = createApplianceFromPreset("microwave_oven", []);
  return [
    ...planCheck("hero changes", wapdaCustomPeak, heroAppliances(), 0, (plan) =>
      expectTips(plan, [
        {
          en: `Trim 1.5-ton AC runtime by 1.0 hr/day during the ${CUSTOM_PEAK} peak window.`,
          ur: `AC (1.5 ton) ko peak time (${CUSTOM_PEAK}) mein rozana 1.0 ghanta kam chalayen.`,
        },
        HERO.motorSolar,
        {
          en: `Iron clothes outside the active peak window (${CUSTOM_PEAK}).`,
          ur: `Kapron ki istri peak time (${CUSTOM_PEAK}) se pehle ya baad mein karein.`,
        },
      ]),
    ),
    ...planCheck("motor to off-peak", wapdaCustomPeak, motorOffPeak, 100, (plan) =>
      expectTip(plan, {
        en: "Run the 1 HP water motor after 9:00 PM or early morning instead of peak evening hours.",
        ur: "Paani ki motor (1 HP) 9:00 PM ke baad ya subah sawere chalayen, shaam ke peak time mein nahi.",
      }),
    ),
    ...planCheck("microwave to off-peak", wapdaCustomPeak, [{ ...microwave, simulatedWindow: "off_peak" }], 0, (plan) =>
      expectTip(plan, {
        en: "Cook or reheat with the microwave before 5:00 PM or after 9:00 PM.",
        ur: "Microwave mein khana 5:00 PM se pehle ya 9:00 PM ke baad pakayen ya garam karein.",
      }),
    ),
    ...planCheck("empty list", wapdaCustomPeak, [], 0, (plan) =>
      expectTip(plan, {
        en: `Avoid running heavy loads (iron, water motor, washing machine, geyser) during ${CUSTOM_PEAK}.`,
        ur: `Peak time (${CUSTOM_PEAK}) mein bhaari cheezein (istri, motor, washing machine, geyser) na chalayen.`,
      }),
    ),
    ...planCheck("untouched defaults", wapdaCustomPeak, defaults(), 0, (plan) =>
      expectTip(plan, {
        en: `Avoid running heavy loads (AC, iron, motor, washer) during ${CUSTOM_PEAK}.`,
        ur: `Peak time (${CUSTOM_PEAK}) mein bhaari cheezein (AC, istri, motor, washing machine) na chalayen.`,
      }),
    ),
  ];
});

runCase("K-Electric summer peak (18:30–22:30) flows into every peak-dependent tip", () =>
  planCheck("hero changes", keSummer, heroAppliances(), 90, (plan) =>
    expectTips(plan, [
      {
        en: `Trim 1.5-ton AC runtime by 1.0 hr/day during the ${SUMMER_PEAK} peak window.`,
        ur: `AC (1.5 ton) ko peak time (${SUMMER_PEAK}) mein rozana 1.0 ghanta kam chalayen.`,
      },
      HERO.motorSolar,
      {
        en: `Iron clothes outside the active peak window (${SUMMER_PEAK}).`,
        ur: `Kapron ki istri peak time (${SUMMER_PEAK}) se pehle ya baad mein karein.`,
      },
      {
        en: `Reserve the 5 kWh battery to power essential evening loads during ${SUMMER_PEAK}.`,
        ur: `5 kWh battery ko shaam ${SUMMER_PEAK} ke zaroori kaamon (pankhe, lights, fridge) ke liye bacha kar rakhein.`,
      },
    ]),
  ),
);

runCase("Slab tip branch: shown for 1–60 units over (singular for 1), hidden for 61 and the lowest slab", () => [
  ...planCheck("60 over", unitsBill(460), [], 0, (plan) => expectTips(plan, [HEAVY_FALLBACK, TANK_NO_SOLAR, slabTip(60, 400)])),
  ...planCheck("61 over", unitsBill(461), [], 0, (plan) => expectTips(plan, [HEAVY_FALLBACK, TANK_NO_SOLAR, STANDBY])),
  ...planCheck("1 over", unitsBill(401), [], 0, (plan) => expectTips(plan, [HEAVY_FALLBACK, TANK_NO_SOLAR, slabTip(1, 400)])),
  ...planCheck("80 units (lowest slab)", unitsBill(80), [], 0, (plan) => expectTips(plan, [HEAVY_FALLBACK, TANK_NO_SOLAR, STANDBY])),
]);

runCase("Likely savings 0 branch (and the savings range when > 0)", () => {
  const zeroLines: Extra = (plan, result) =>
    result.monthlyEnergySavingsRange.likely === 0 &&
    plan.englishMessage.includes("The simulator shows no savings yet. Try these steps and compare next month's bill.") &&
    plan.romanUrduMessage.includes("Abhi simulator mein bachat zero hai. Upar wale steps follow karein, phir agle bill mein farq dekhein.")
      ? []
      : [`zero-savings lines missing (likely = ${result.monthlyEnergySavingsRange.likely})`];
  const longerAc = defaults().map((a): ApplianceConfig =>
    a.id === "ac_inverter" ? { ...a, simulatedWindow: "off_peak", simulatedHoursPerDay: 8 } : a,
  );
  return [
    ...planCheck("WAPDA, untouched defaults, 0%", wapdaBill, defaults(), 0, zeroLines),
    ...planCheck("hero bill, untouched, battery 30%", heroBill, defaults(), 30, zeroLines),
    ...planCheck("empty list, hero bill 0%", heroBill, [], 0, zeroLines),
    ...planCheck("AC leaves the peak but runs far longer", wapdaBill, longerAc, 0, zeroLines),
    ...planCheck("hero demo", heroBill, heroAppliances(), 90, (plan, result) =>
      result.monthlyEnergySavingsRange.likely > 0 &&
      /Estimated savings: \*Rs\. [\d,]+ – Rs\. [\d,]+ per month\* in energy charges\./.test(plan.englishMessage) &&
      /taqreeban \*Rs\. [\d,]+ – Rs\. [\d,]+\* energy charges mein bachat/.test(plan.romanUrduMessage)
        ? []
        : ["savings range missing"],
    ),
  ];
});

runCase("Two stock motors: identical shifts merge; different shifts give two motor tips", () => {
  const base = defaults();
  const two = [...base, cloneAppliance(byId(base, "water_motor"), base)];
  const same = two.map((a): ApplianceConfig => (applianceKindOf(a) === "water_motor" ? { ...a, simulatedWindow: "solar_daytime" } : a));
  const different = two.map((a): ApplianceConfig => {
    if (a.id === "water_motor") return { ...a, simulatedWindow: "solar_daytime" };
    if (a.id === "water_motor__2") return { ...a, simulatedWindow: "off_peak" };
    return a;
  });
  return [
    ...planCheck("same shift", heroBill, same, 90, (plan) => expectApplianceTips(plan, [HERO.motorSolar.en])),
    ...planCheck("different shifts", heroBill, different, 90, (plan) =>
      expectApplianceTips(plan, [
        HERO.motorSolar.en,
        "Run the 1 HP water motor after 10:00 PM or early morning instead of peak evening hours.",
      ]),
    ),
  ];
});

runCase("Non-finite numbers in an appliance never print NaN / undefined", () => {
  const odd = (patch: Partial<ApplianceConfig>) =>
    defaults().map((a): ApplianceConfig => (a.id === "water_motor" ? { ...a, ...patch } : a));
  return [
    ...planCheck("simulated hours NaN", heroBill, odd({ simulatedHoursPerDay: Number.NaN }), 90),
    ...planCheck("baseline hours NaN, moved", heroBill, odd({ baselineHoursPerDay: Number.NaN, simulatedWindow: "solar_daytime" }), 90),
    ...planCheck("kW NaN", wapdaBill, odd({ currentKw: Number.NaN }), 0),
    ...planCheck("battery allocation NaN", heroBill, heroAppliances(), Number.NaN),
  ];
});

// ---------------------------------------------------------------------------
// Seeded random add / remove / clone / edit sequences
// ---------------------------------------------------------------------------

type Rand = () => number;

/** mulberry32: small deterministic PRNG. */
function mulberry32(seed: number): Rand {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pick = <T>(rand: Rand, items: readonly T[]): T => items[Math.floor(rand() * items.length)];

const CUSTOM_NAMES: readonly string[] = [
  "Heater",
  "Bedroom AC",
  "Air Fryer",
  "Pump room light",
  "Iron Man lamp",
  "Water heater",
  "Fan heater",
  "Deep freezer (shop)",
  `Mom's "special" kettle`,
  "Café ☕ machine",
  "Geyser",
  "Washing machine",
  "Microwave",
  "x",
  "",
  "   ",
  "PS5 + TV",
  "Rod light",
  "A".repeat(120),
  "AC",
];
const RENAMES: readonly string[] = [
  "",
  "   ",
  "roof pump",
  "Steam Iron",
  "Heater\n• injected line",
  "Tab\tseparated",
  "  padded   name  ",
  "Geyser",
  "GEYSER",
  "geyser",
  "AC",
  "Bedroom AC #2",
  "Line\r\nbreak",
  "*bold* _italic_",
  "1 HP Water Motor",
  "Electric Iron",
  "Washing Machine #3",
  "🔥 heater",
  "B".repeat(400),
];
const EDIT_OPS = ["move", "rebase", "cut", "grow", "kw", "rename"] as const;
type EditOp = (typeof EDIT_OPS)[number];
const LIST_OPS = ["addPreset", "addCustom", "clone", "remove", ...EDIT_OPS, ...EDIT_OPS] as const;
const BATTERIES: readonly number[] = [0, 30, 59, 60, 90, 100];
const POLICIES: readonly SolarPolicyMode[] = ["self_consumption", "net_billing_2026", "legacy_net_metering"];
const MODES: readonly SlabCalcMode[] = ["marginal_rate", "slab_wide"];

function editAppliance(rand: Rand, a: ApplianceConfig, op: EditOp): ApplianceConfig {
  switch (op) {
    case "move":
      return { ...a, simulatedWindow: pick(rand, WINDOWS) };
    case "rebase":
      return { ...a, baselineWindow: pick(rand, WINDOWS) };
    case "cut": {
      const cut = pick(rand, [0.01, 0.05, 0.25, 0.5, 1, 2, 24]);
      return { ...a, simulatedHoursPerDay: Math.max(0, Math.round((a.baselineHoursPerDay - cut) * 100) / 100) };
    }
    case "grow":
      return { ...a, simulatedHoursPerDay: Math.min(24, a.baselineHoursPerDay + pick(rand, [0.5, 2, 6])) };
    case "kw":
      return { ...a, currentKw: pick(rand, [0, 0.05, 0.5, 1.2, 3]) };
    case "rename":
      return { ...a, name: pick(rand, RENAMES) };
  }
}

function applyRandomOp(rand: Rand, list: readonly ApplianceConfig[]): { list: ApplianceConfig[]; note: string } {
  const op = list.length === 0 ? pick(rand, ["addPreset", "addCustom"] as const) : pick(rand, LIST_OPS);
  switch (op) {
    case "addPreset": {
      const window = rand() < 0.5 ? pick(rand, WINDOWS) : undefined;
      const a = createApplianceFromPreset(pick(rand, PRESET_KEYS), list, window ? { window } : {});
      return { list: [...list, a], note: `add ${a.id}` };
    }
    case "addCustom": {
      const input = {
        name: pick(rand, CUSTOM_NAMES),
        kw: pick(rand, [0.1, 0.5, 1.5, 2.5]),
        hours: pick(rand, [0.5, 1, 3, 8]),
        window: pick(rand, WINDOWS),
      };
      const a = createCustomAppliance(input, list);
      return { list: [...list, a], note: `add ${a.id}` };
    }
    case "clone": {
      const source = pick(rand, list);
      const a = cloneAppliance(source, list);
      return { list: [...list, a], note: `clone ${source.id} → ${a.id}` };
    }
    case "remove": {
      const i = Math.floor(rand() * list.length);
      return { list: list.filter((_, j) => j !== i), note: `remove ${list[i].id}` };
    }
    default: {
      const i = Math.floor(rand() * list.length);
      const edited = editAppliance(rand, list[i], op);
      return { list: list.map((a, j) => (j === i ? edited : a)), note: `${op} ${list[i].id}` };
    }
  }
}

function randomSequences(seed: number, sequences: number, steps: number): string[] {
  const rand = mulberry32(seed);
  const problems: string[] = [];
  for (let s = 0; s < sequences && problems.length < 10; s += 1) {
    let list: ApplianceConfig[] = pick(rand, [[], defaults(), heroAppliances()]);
    const log: string[] = [];
    for (let step = 0; step < steps; step += 1) {
      const next = applyRandomOp(rand, list);
      list = next.list;
      log.push(next.note);
      const bill = pick(rand, RANDOM_BILLS);
      const battery = pick(rand, BATTERIES);
      const options: RunOptions = { policy: pick(rand, POLICIES), mode: pick(rand, MODES) };
      const current = list;
      const found = planCheck(
        `seed ${seed} seq ${s} step ${step}, ${bill.id}, battery ${battery}%, ${options.policy}/${options.mode}; ops: ${log.join("; ")}`,
        bill,
        current,
        battery,
        (plan) => removedProblems(current, plan),
        options,
      );
      if (found.length > 0) {
        problems.push(...found);
        break;
      }
    }
  }
  return problems;
}

for (const seed of [1, 7, 42, 1337, 20261208, 987654321]) {
  runCase(`Seeded random add/remove/clone/edit sequences (seed ${seed}: 60 sequences × 14 steps)`, () =>
    randomSequences(seed, 60, 14),
  );
}

// ---------------------------------------------------------------------------

console.log(
  failedCases === 0
    ? `\nAll ${passedCases} adversarial cases passed.\n`
    : `\n${failedCases} of ${passedCases + failedCases} adversarial case(s) FAILED.\n`,
);
process.exit(failedCases === 0 ? 0 : 1);
