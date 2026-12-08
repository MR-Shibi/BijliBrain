/**
 * Adversarial verification for the Usage Intake Bot engine (src/lib/intakeBotEngine.ts).
 *
 * Deterministic: enumerated tricky cases plus a seeded pseudo-random conversation fuzz
 * (mulberry32 with a fixed seed; no Math.random). Every engine call made here is also
 * re-checked at the end for purity (inputs unchanged, frozen inputs give the same output),
 * determinism (same input twice → deep-equal output), invariants (unique ids, finite numbers,
 * slider ranges, sequential message ids) and that runBillSimulation never throws on the result.
 *
 * Run from the repo root: npx tsx scripts/verifyIntakeBotAdversarial.ts   (exit 1 on failure)
 */

import { applianceKindOf, createCustomAppliance } from "../src/data/appliancePresets";
import { DEFAULT_APPLIANCES } from "../src/data/appliances";
import { SAMPLE_BILLS } from "../src/data/sampleBills";
import { createInitialIntakeBot, processIntakeUserReply } from "../src/lib/intakeBotEngine";
import type { ProcessIntakeParams, ProcessIntakeResult } from "../src/lib/intakeBotEngine";
import { runBillSimulation } from "../src/lib/tariffEngine";
import type { ApplianceConfig, AppliancePresetKey, BillData, BillIntakeMessage, IntakeBotState } from "../src/types/bijli";

let passed = 0;
let failed = 0;
function check(label: string, ok: boolean, detail = ""): void {
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${!ok && detail ? ` — ${detail}` : ""}`);
  if (ok) passed += 1;
  else failed += 1;
}
/** Runs one case; a thrown error is a failure instead of aborting the script. */
function test(label: string, body: () => boolean | [boolean, string]): void {
  try {
    const out = body();
    const [ok, detail] = typeof out === "boolean" ? [out, ""] : out;
    check(label, ok, detail);
  } catch (error) {
    check(label, false, `threw: ${error instanceof Error ? error.stack ?? error.message : String(error)}`);
  }
}

/* ------------------------------------------------------------------ */
/* Fixtures & helpers                                                  */
/* ------------------------------------------------------------------ */

const hero = SAMPLE_BILLS[0];
const wapda = SAMPLE_BILLS[1];
const noBatteryHero: BillData = { ...hero, batteryCapacityKwh: 0 };
const summerKe: BillData = { ...hero, season: "summer" };
const customPeakWapda: BillData = { ...wapda, customPeakStart: "17:00", customPeakEnd: "21:00" };
const base = DEFAULT_APPLIANCES;
const sharedSnapshot = JSON.stringify({ bills: SAMPLE_BILLS, base });
const SANE_MAX_KW = 50;
const HUGE = "9".repeat(400);

interface Session {
  state: IntakeBotState;
  appliances: ApplianceConfig[];
  battery: number;
  bill: BillData;
  result?: ProcessIntakeResult;
}

/** Every engine call, re-checked at the end (determinism, purity, invariants, simulation). */
const calls: { params: ProcessIntakeParams; result: ProcessIntakeResult }[] = [];
const purityViolations: string[] = [];

function start(bill: BillData = hero, appliances: ApplianceConfig[] = base, battery = 80): Session {
  return { state: createInitialIntakeBot(bill, appliances), appliances, battery, bill };
}

function say(text: string, from: Partial<Session> = {}): Session {
  const bill = from.bill ?? hero;
  const appliances = from.appliances ?? base;
  const battery = from.battery ?? 80;
  const state = from.state ?? createInitialIntakeBot(bill, appliances);
  const params: ProcessIntakeParams = { state, userText: text, bill, appliances, batteryAllocation: battery };
  const before = JSON.stringify(params);
  const result = processIntakeUserReply(params);
  if (JSON.stringify(params) !== before) purityViolations.push(text.slice(0, 60));
  calls.push({ params, result });
  return {
    state: result.nextState,
    appliances: result.nextAppliances,
    battery: result.nextBatteryAllocation,
    bill: result.nextBillPatch ? { ...bill, ...result.nextBillPatch } : bill,
    result,
  };
}

/** Sessions at each of the four steps (initial message, then "next" three times). */
function walk(bill: BillData, appliances: ApplianceConfig[], battery = 80): Session[] {
  const s1 = start(bill, appliances, battery);
  const s2 = say("next", s1);
  const s3 = say("next", s2);
  return [s1, s2, s3, say("next", s3)];
}

const ofKind = (list: readonly ApplianceConfig[], kind: AppliancePresetKey): ApplianceConfig[] =>
  list.filter((a) => applianceKindOf(a) === kind);
const countOf = (s: Session, kind: AppliancePresetKey): number => ofKind(s.appliances, kind).length;
const firstOf = (s: Session, kind: AppliancePresetKey): ApplianceConfig | undefined => ofKind(s.appliances, kind)[0];
const byId = (s: Session, id: string): ApplianceConfig | undefined => s.appliances.find((a) => a.id === id);
const lastBot = (s: Session): BillIntakeMessage => s.state.messages[s.state.messages.length - 1];
const botText = (s: Session): string => lastBot(s).text;
const didNotCatch = (s: Session): boolean => botText(s).includes("didn't catch");
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
const show = (a: ApplianceConfig | undefined): string =>
  a ? `${a.name} [${a.id}] ${a.currentKw} kW ${a.simulatedHoursPerDay} h ${a.simulatedWindow} (base ${a.baselineHoursPerDay} h ${a.baselineWindow})` : "missing";
const kinds = (s: Session): string => s.appliances.map((a) => a.id).join(", ");

function likelySavings(bill: BillData, appliances: ApplianceConfig[], battery = 80): number {
  return runBillSimulation({ bill, appliances, solarPolicy: "net_billing_2026", slabCalcMode: "slab_wide", batteryPeakAllocationPercent: battery })
    .monthlyEnergySavingsRange.likely;
}

const heaterPeak = createCustomAppliance({ name: "Heater", kw: 2, hours: 2, window: "active_peak" }, []);
const tvPeak = createCustomAppliance({ name: "TV", kw: 0.1, hours: 5, window: "active_peak" }, [heaterPeak]);
const bedroomAc = createCustomAppliance({ name: "Bedroom AC", kw: 1.2, hours: 4, window: "active_peak" }, base);
const charger = createCustomAppliance({ name: "Battery charger", kw: 0.3, hours: 3, window: "active_peak" }, base);
const withBedroom = [...base, bedroomAc];
const withTv = [...base, createCustomAppliance({ name: "TV", kw: 0.1, hours: 5, window: "active_peak" }, base)];
const withCharger = [...base, charger];
const twoFans = say("2 fans");

/* ------------------------------------------------------------------ */
/* Roman Urdu & mixed sentences                                        */
/* ------------------------------------------------------------------ */
console.log("\nRoman Urdu & mixed sentences");

test('"mere ghar mein do AC aur teen pankhe hain" → 2 ACs, 3 fans, rest intact', () => {
  const s = say("mere ghar mein do AC aur teen pankhe hain");
  return [countOf(s, "ac_inverter") === 2 && countOf(s, "fan") === 3 && s.appliances.length === 9, kinds(s)];
});
test("…adding those units leaves the simulated savings unchanged", () => {
  const s = say("mere ghar mein do AC aur teen pankhe hain");
  return [likelySavings(hero, s.appliances) === likelySavings(hero, base), `${likelySavings(hero, base)} → ${likelySavings(hero, s.appliances)}`];
});
test('"geyser nahi hai aur fridge bhi hai" → geyser removed, fridge added', () => {
  const s = say("geyser nahi hai aur fridge bhi hai");
  return [countOf(s, "electric_geyser") === 0 && countOf(s, "fridge_freezer") === 1, kinds(s)];
});
test('"fridge bhi hai" twice → still one fridge (states it exists, no duplicate)', () => {
  const once = say("fridge bhi hai");
  const twice = say("fridge bhi hai", once);
  return [countOf(once, "fridge_freezer") === 1 && countOf(twice, "fridge_freezer") === 1, `${countOf(once, "fridge_freezer")} then ${countOf(twice, "fridge_freezer")}`];
});
test('"AC bhi 2 ghante" → the one AC runs 2 h (no second AC)', () => {
  const s = say("AC bhi 2 ghante");
  return [countOf(s, "ac_inverter") === 1 && firstOf(s, "ac_inverter")?.simulatedHoursPerDay === 2, kinds(s)];
});
test('"ek aur AC 4 ghante" → +1 AC whose baseline = simulated (bill unchanged)', () => {
  const s = say("ek aur AC 4 ghante");
  const clone = ofKind(s.appliances, "ac_inverter")[1];
  return [
    countOf(s, "ac_inverter") === 2 && clone?.baselineHoursPerDay === 4 && clone.simulatedHoursPerDay === 4 && likelySavings(hero, s.appliances) === likelySavings(hero, base),
    show(clone),
  ];
});
test('"motor subah 7 baje" → off_peak, hours and baseline untouched', () => {
  const m = firstOf(say("motor subah 7 baje"), "water_motor");
  return [m?.simulatedWindow === "off_peak" && m.simulatedHoursPerDay === 1 && m.baselineWindow === "active_peak", show(m)];
});
test('"istri raat ko" → iron off_peak', () => {
  const iron = firstOf(say("istri raat ko"), "electric_iron");
  return [iron?.simulatedWindow === "off_peak", show(iron)];
});
test('"motor dopahar 2 baje" → solar_daytime', () => {
  const m = firstOf(say("motor dopahar 2 baje"), "water_motor");
  return [m?.simulatedWindow === "solar_daytime", show(m)];
});
test('"AC raat 11 baje" → off_peak (after the 10 PM peak end)', () => {
  const ac = firstOf(say("AC raat 11 baje"), "ac_inverter");
  return [ac?.simulatedWindow === "off_peak", show(ac)];
});
test('"AC din mein 5 ghante" → 5 h/day, window unchanged ("din mein" = per day)', () => {
  const ac = firstOf(say("AC din mein 5 ghante"), "ac_inverter");
  return [ac?.simulatedHoursPerDay === 5 && ac.simulatedWindow === "active_peak", show(ac)];
});
test('"motor din ko" → solar_daytime (day phrase without hours still moves it)', () => {
  const m = firstOf(say("motor din ko"), "water_motor");
  return [m?.simulatedWindow === "solar_daytime", show(m)];
});
test('"do pankhe" → 2 fans', () => countOf(say("do pankhe"), "fan") === 2);
test('"motor 13:30" → solar, "motor 7:15 pm" → peak, "motor 12 baje raat" → off-peak', () => {
  const w = (t: string) => firstOf(say(t), "water_motor")?.simulatedWindow;
  const got = [w("motor 13:30"), w("motor 7:15 pm"), w("motor 12 baje raat")];
  return [same(got, ["solar_daytime", "active_peak", "off_peak"]), got.join(", ")];
});

/* ------------------------------------------------------------------ */
/* Plurals & casing                                                    */
/* ------------------------------------------------------------------ */
console.log("\nPlurals & casing");

test('"3 ACs" → 3 ACs', () => countOf(say("3 ACs"), "ac_inverter") === 3);
test('"A/C 4 hours" → AC 4 h, still one AC', () => {
  const s = say("A/C 4 hours");
  return [countOf(s, "ac_inverter") === 1 && firstOf(s, "ac_inverter")?.simulatedHoursPerDay === 4, show(firstOf(s, "ac_inverter"))];
});
test('"Fans" → one fan added', () => countOf(say("Fans"), "fan") === 1);
test('"FANS x3" → 3 fans', () => countOf(say("FANS x3"), "fan") === 3);
test('"ADD 2 FANS 8 HRS" → 2 fans at 8 h', () => {
  const fans = ofKind(say("ADD 2 FANS 8 HRS").appliances, "fan");
  return [fans.length === 2 && fans.every((f) => f.simulatedHoursPerDay === 8 && f.baselineHoursPerDay === 8), fans.map(show).join(" | ")];
});
test('"remove ACs" (from 2) → no ACs left, rest intact', () => {
  const s = say("remove ACs", say("2 ACs"));
  return [countOf(s, "ac_inverter") === 0 && s.appliances.length === base.length - 1, kinds(s)];
});

/* ------------------------------------------------------------------ */
/* Peak vs off-peak                                                    */
/* ------------------------------------------------------------------ */
console.log("\nPeak vs off-peak disambiguation");

for (const text of ["iron off peak", "iron off-peak", "iron offpeak", "Iron OFF PEAK", "iron off_peak"]) {
  test(`"${text}" → off_peak`, () => {
    const iron = firstOf(say(text), "electric_iron");
    return [iron?.simulatedWindow === "off_peak", show(iron)];
  });
}
test('"geyser peak" → active_peak (geyser starts off-peak)', () => firstOf(say("geyser peak"), "electric_geyser")?.simulatedWindow === "active_peak");
for (const text of ["AC non-peak", "AC not peak", "AC peak nahi", "no AC in peak", "AC peak mein mat chalao"]) {
  test(`"${text}" → AC kept, moved off-peak`, () => {
    const s = say(text);
    return [countOf(s, "ac_inverter") === 1 && firstOf(s, "ac_inverter")?.simulatedWindow === "off_peak", show(firstOf(s, "ac_inverter"))];
  });
}
for (const text of ["motor from peak to solar", "motor peak se solar"]) {
  test(`"${text}" → solar_daytime`, () => firstOf(say(text), "water_motor")?.simulatedWindow === "solar_daytime");
}
test('"AC peak se hatao" → AC kept, moved off-peak (not deleted)', () => {
  const s = say("AC peak se hatao");
  return [countOf(s, "ac_inverter") === 1 && firstOf(s, "ac_inverter")?.simulatedWindow === "off_peak", kinds(s)];
});
test('"remove motor from peak" → motor kept, moved off-peak', () => {
  const s = say("remove motor from peak");
  return [countOf(s, "water_motor") === 1 && firstOf(s, "water_motor")?.simulatedWindow === "off_peak", kinds(s)];
});
test('"drop AC to 2 hours" → AC kept at 2 h (not deleted)', () => {
  const s = say("drop AC to 2 hours");
  return [countOf(s, "ac_inverter") === 1 && firstOf(s, "ac_inverter")?.simulatedHoursPerDay === 2, kinds(s)];
});
test('"drop the geyser" → still removes it', () => countOf(say("drop the geyser"), "electric_geyser") === 0);

/* ------------------------------------------------------------------ */
/* Hours per day never change the window                               */
/* ------------------------------------------------------------------ */
console.log("\nPer-day phrasing");

for (const text of ["AC 5 hours a day", "AC 5 hours per day", "AC 5 hours daily", "AC roz 5 ghante", "AC 5 hrs every day", "AC rozana 5 ghante"]) {
  test(`"${text}" → 5 h, window unchanged`, () => {
    const ac = firstOf(say(text), "ac_inverter");
    return [ac?.simulatedHoursPerDay === 5 && ac.simulatedWindow === "active_peak", show(ac)];
  });
}

/* ------------------------------------------------------------------ */
/* "do": Roman Urdu two vs English verb                                */
/* ------------------------------------------------------------------ */
console.log('\n"do" as a number vs an English verb');

test('"what do I do" → nothing counted or changed', () => {
  const s = say("what do I do");
  return [same(s.appliances, base) && s.battery === 80, kinds(s)];
});
for (const text of ["how do ACs work", "what do ACs cost", "why do fans matter"]) {
  test(`"${text}" → counts unchanged`, () => {
    const s = say(text);
    return [countOf(s, "ac_inverter") === 1 && countOf(s, "fan") <= 1, kinds(s)];
  });
}
test('"do AC" (Roman Urdu "two ACs") still → 2 ACs', () => countOf(say("do AC"), "ac_inverter") === 2);
test('"I do have 2 ACs" → 2 ACs', () => countOf(say("I do have 2 ACs"), "ac_inverter") === 2);

/* ------------------------------------------------------------------ */
/* Number words vs digits                                              */
/* ------------------------------------------------------------------ */
console.log("\nNumber words vs digits");

test('"teen AC" ≡ "3 AC" (identical lists, 3 ACs)', () => {
  const words = say("teen AC");
  return same(words.appliances, say("3 AC").appliances) && countOf(words, "ac_inverter") === 3;
});
test('"paanch fans" → 5, "das pankhe" → 10', () => countOf(say("paanch fans"), "fan") === 5 && countOf(say("das pankhe"), "fan") === 10);
test('"AC teen ghante" → 3 h, still one AC', () => {
  const s = say("AC teen ghante");
  return [countOf(s, "ac_inverter") === 1 && firstOf(s, "ac_inverter")?.simulatedHoursPerDay === 3, kinds(s)];
});
test('"AC dedh ghanta" → 1.5 h, "AC dhai ghante" → 2.5 h', () =>
  firstOf(say("AC dedh ghanta"), "ac_inverter")?.simulatedHoursPerDay === 1.5 && firstOf(say("AC dhai ghante"), "ac_inverter")?.simulatedHoursPerDay === 2.5);
test('"zero fans" → no fan added', () => {
  const s = say("zero fans");
  return [countOf(s, "fan") === 0 && !didNotCatch(s), kinds(s)];
});
test('"zero geysers" → geyser removed', () => countOf(say("zero geysers"), "electric_geyser") === 0);

/* ------------------------------------------------------------------ */
/* Multipliers                                                         */
/* ------------------------------------------------------------------ */
console.log("\nMultipliers (x2)");

for (const [text, kind, n] of [
  ["AC x2", "ac_inverter", 2],
  ["fan×2", "fan", 2],
  ["fan x 3", "fan", 3],
  ["2x fan", "fan", 2],
  ["2 x AC", "ac_inverter", 2],
] as const) {
  test(`"${text}" → ${n} × ${kind}`, () => {
    const s = say(text);
    return [countOf(s, kind) === n, kinds(s)];
  });
}

/* ------------------------------------------------------------------ */
/* Count zero & repeats                                                */
/* ------------------------------------------------------------------ */
console.log("\nCount zero & repeats");

test('"0 fans" with no fans → no change, still understood', () => {
  const s = say("0 fans");
  return [same(s.appliances, base) && !didNotCatch(s) && !lastBot(s).appliedSummary, botText(s)];
});
test('"0 AC" → AC removed, rest intact', () => {
  const s = say("0 AC");
  return [countOf(s, "ac_inverter") === 0 && s.appliances.length === base.length - 1, kinds(s)];
});
test('"2 ACs" twice → stays 2, second reply notes it', () => {
  const again = say("2 ACs", say("2 ACs"));
  return [countOf(again, "ac_inverter") === 2 && !lastBot(again).appliedSummary && botText(again).includes("already"), botText(again)];
});

/* ------------------------------------------------------------------ */
/* Removing                                                            */
/* ------------------------------------------------------------------ */
console.log("\nRemoving");

test('"remove fridge" (absent) → no change, says so', () => {
  const s = say("remove fridge");
  return [s.appliances === base && !lastBot(s).appliedSummary && botText(s).includes("no Fridge"), botText(s)];
});
test('"no fridge" (absent) → no change, understood', () => {
  const s = say("no fridge");
  return [same(s.appliances, base) && !didNotCatch(s), botText(s)];
});
test("removing the pending appliance clears pendingApplianceId and the kW chips", () => {
  const ask = say("add water dispenser");
  const id = ask.state.pendingApplianceId ?? "";
  const s = say("remove water dispenser", ask);
  const qr = (lastBot(s).quickReplies ?? []).map((q) => q.value);
  return [id !== "" && byId(s, id) === undefined && s.state.pendingApplianceId === undefined && !qr.some((v) => /kw$/.test(v)), `${id} pending=${s.state.pendingApplianceId} chips=${qr.join("|")}`];
});
test('"0 water dispenser" on the pending appliance → removed, pending cleared', () => {
  const ask = say("add water dispenser");
  const s = say("0 water dispenser", ask);
  return [s.appliances.length === base.length && s.state.pendingApplianceId === undefined, kinds(s)];
});

/* ------------------------------------------------------------------ */
/* Huge, zero and negative values                                      */
/* ------------------------------------------------------------------ */
console.log("\nHuge, zero & negative values");

test('"add fridge 0 kw" → preset default 0.15 kW', () => firstOf(say("add fridge 0 kw"), "fridge_freezer")?.currentKw === 0.15);
test('"add heater 0 kw" → custom default 0.5 kW, asks for the kW', () => {
  const s = say("add heater 0 kw");
  const h = s.appliances[s.appliances.length - 1];
  return [h.name === "Heater" && h.currentKw === 0.5 && s.state.pendingApplianceId === h.id, show(h)];
});
test('"add fridge 30 hours" → 24 h (maxHours 24)', () => {
  const f = firstOf(say("add fridge 30 hours"), "fridge_freezer");
  return [f?.simulatedHoursPerDay === 24 && f.baselineHoursPerDay === 24 && f.maxHours === 24, show(f)];
});
test('"AC 30 hours" → 24 h, maxHours ≤ 24', () => {
  const ac = firstOf(say("AC 30 hours"), "ac_inverter");
  return [ac?.simulatedHoursPerDay === 24 && ac.maxHours <= 24, show(ac)];
});
test(`"add heater 99999 kw" → finite, at most ${SANE_MAX_KW} kW`, () => {
  const s = say("add heater 99999 kw");
  const h = s.appliances[s.appliances.length - 1];
  return [Number.isFinite(h.currentKw) && h.currentKw > 0 && h.currentKw <= SANE_MAX_KW && Number.isFinite(h.maxKw), show(h)];
});
test("400-digit kW / hours / % / kWh / units → finite, in range, no throw", () => {
  const fridge = firstOf(say(`add fridge ${HUGE} kw`), "fridge_freezer");
  const fan = firstOf(say(`fan ${HUGE} hours`), "fan");
  const pct = say(`battery ${HUGE}%`);
  const cap = say(`battery ${HUGE} kwh`, { bill: noBatteryHero });
  const exp = say(`exported ${HUGE} units`);
  const capKwh = cap.bill.batteryCapacityKwh;
  const units = exp.bill.unitsExportedSolar;
  const ok =
    fridge !== undefined && Number.isFinite(fridge.currentKw) && fridge.currentKw <= SANE_MAX_KW &&
    fan !== undefined && fan.simulatedHoursPerDay <= 24 &&
    pct.battery >= 0 && pct.battery <= 100 &&
    Number.isFinite(capKwh) && capKwh <= 1000 && Number.isFinite(units) && units <= 1_000_000;
  return [ok, `fridge ${show(fridge)} · fan ${show(fan)} · battery ${pct.battery}% · cap ${capKwh} · export ${units}`];
});
test('"battery -10%" → allocation unchanged (the minus sign is not dropped), says why', () => {
  const s = say("battery -10%");
  return [s.battery === 80 && !didNotCatch(s) && /negative/i.test(botText(s)), `${s.battery}% · ${botText(s).split("\n")[0]}`];
});
test('"AC -2 hours" → hours unchanged, says why', () => {
  const s = say("AC -2 hours");
  const ac = firstOf(s, "ac_inverter");
  return [countOf(s, "ac_inverter") === 1 && ac?.simulatedHoursPerDay === 3 && /negative/i.test(botText(s)), `${show(ac)} · ${botText(s).split("\n")[0]}`];
});
test('"add heater -2 kw" → custom heater at the default kW, asks for the kW', () => {
  const s = say("add heater -2 kw");
  const h = s.appliances[s.appliances.length - 1];
  return [h.name === "Heater" && h.currentKw === 0.5 && s.state.pendingApplianceId === h.id, show(h)];
});
test('"solar -50 units" → export unchanged', () => {
  const s = say("solar -50 units");
  return [s.result?.nextBillPatch === undefined && s.bill.unitsExportedSolar === hero.unitsExportedSolar, JSON.stringify(s.result?.nextBillPatch)];
});
test('"+1 fan" (from 2 fans) → 3 fans', () => {
  const s = say("+1 fan", twoFans);
  return [countOf(twoFans, "fan") === 2 && countOf(s, "fan") === 3, kinds(s)];
});
test('"AC +2 hours" / "AC +2h" → no extra AC (a "+" value is not an add)', () => {
  const spaced = say("AC +2 hours");
  const tight = say("AC +2h");
  return [countOf(spaced, "ac_inverter") === 1 && countOf(tight, "ac_inverter") === 1 && spaced.appliances.length === base.length, `${kinds(spaced)} · ${kinds(tight)}`];
});
test('"+2 ACs" → 3 ACs; "AC −2 hours" (unicode minus) → ignored like "-2"', () => {
  const plus = say("+2 ACs");
  const unicode = firstOf(say("AC −2 hours"), "ac_inverter");
  return [countOf(plus, "ac_inverter") === 3 && unicode?.simulatedHoursPerDay === 3, `${kinds(plus)} · ${show(unicode)}`];
});
test('"22 fans" / "fan 12 hours" / "2-3 hours" → never read as negative', () => {
  const fans = say("22 fans");
  const hours = firstOf(say("fan 12 hours"), "fan");
  const range = firstOf(say("AC 2-3 hours"), "ac_inverter");
  return [
    countOf(fans, "fan") === 20 && hours?.simulatedHoursPerDay === 12 && range?.simulatedHoursPerDay === 3 && !/negative/i.test(botText(fans)),
    `${countOf(fans, "fan")} fans · ${show(hours)} · ${show(range)}`,
  ];
});
test('"add custom no frost fridge 0.2 kw" → custom appliance; "remove custom heater" (absent) adds nothing', () => {
  const custom = say("add custom no frost fridge 0.2 kw");
  const c = custom.appliances[custom.appliances.length - 1];
  const removal = say("remove custom heater");
  return [c.icon === "Plug" && c.currentKw === 0.2 && countOf(custom, "fridge_freezer") <= 1 && same(removal.appliances, base), `${show(c)} · ${kinds(removal)}`];
});
test('"add heater 1,500 w" → 1.5 kW custom heater, no kW question', () => {
  const s = say("add heater 1,500 w");
  const h = s.appliances[s.appliances.length - 1];
  return [h.name === "Heater" && h.currentKw === 1.5 && s.state.pendingApplianceId === undefined && s.appliances.length === base.length + 1, show(h)];
});
test('"AC 2 more hours" → no extra AC', () => {
  const s = say("AC 2 more hours");
  return [countOf(s, "ac_inverter") === 1, kinds(s)];
});
test('"more fans" (from 2) → 3 fans', () => countOf(say("more fans", twoFans), "fan") === 3);

/* ------------------------------------------------------------------ */
/* Battery & solar                                                     */
/* ------------------------------------------------------------------ */
console.log("\nBattery & solar");

test("battery 150% → 100, full → 100, half → 50, 0% → 0, \"full battery\" → 100", () => {
  const got = ["battery 150%", "battery full", "battery half", "battery 0%", "full battery"].map((t) => say(t).battery);
  return [same(got, [100, 100, 50, 0, 100]), got.join(", ")];
});
test('"battery 5 kwh" (no battery on the bill) → capacity 5', () => say("battery 5 kwh", { bill: noBatteryHero }).result?.nextBillPatch?.batteryCapacityKwh === 5);
test('"5 kw" alone (nothing pending) → not battery: no patch, allocation and list unchanged', () => {
  const s = say("5 kw", { bill: noBatteryHero });
  return [s.result?.nextBillPatch === undefined && s.battery === 80 && same(s.appliances, base) && !didNotCatch(s), botText(s)];
});
test('"5 kwh" alone at the battery step → capacity 5', () => {
  const s = say("5 kwh", walk(noBatteryHero, base)[2]);
  return [s.result?.nextBillPatch?.batteryCapacityKwh === 5, botText(s)];
});
test('"90%" alone at the battery step → allocation 90', () => {
  const s = say("90%", walk(hero, base)[2]);
  return [s.battery === 90, botText(s)];
});
test('"battery 500 kwh" → capped at a home-sized 100 kWh', () => {
  const cap = say("battery 500 kwh", { bill: noBatteryHero }).result?.nextBillPatch?.batteryCapacityKwh;
  return [cap === 100, String(cap)];
});
test('"no solar" → 0, "solar nahi hai" → 0, WAPDA (already 0) → no patch but a note', () => {
  const w = say("no solar", { bill: wapda });
  return [
    say("no solar").result?.nextBillPatch?.unitsExportedSolar === 0 && say("solar nahi hai").result?.nextBillPatch?.unitsExportedSolar === 0 && w.result?.nextBillPatch === undefined && !didNotCatch(w),
    botText(w),
  ];
});
test('"solar" with a pending custom appliance → moves that appliance to solar hours', () => {
  const ask = say("add water dispenser");
  const s = say("solar", ask);
  return [byId(s, ask.state.pendingApplianceId ?? "")?.simulatedWindow === "solar_daytime" && s.result?.nextBillPatch === undefined, botText(s)];
});

/* ------------------------------------------------------------------ */
/* Multiple clauses & a trailing "next"                                */
/* ------------------------------------------------------------------ */
console.log("\nMultiple clauses & navigation");

test('"add fridge, remove geyser and next" → both applied, step advanced', () => {
  const s = say("add fridge, remove geyser and next");
  return [countOf(s, "fridge_freezer") === 1 && countOf(s, "electric_geyser") === 0 && s.state.step === "timing_and_hours", `${s.state.step} · ${kinds(s)}`];
});
test('"2 ACs then next" → 2 ACs, step advanced', () => {
  const s = say("2 ACs then next");
  return [countOf(s, "ac_inverter") === 2 && s.state.step === "timing_and_hours", s.state.step];
});
test('"motor solar, istri raat ko, Next" → both moved, step advanced', () => {
  const s = say("motor solar, istri raat ko, Next", walk(hero, base)[1]);
  return [firstOf(s, "water_motor")?.simulatedWindow === "solar_daytime" && firstOf(s, "electric_iron")?.simulatedWindow === "off_peak" && s.state.step === "battery_and_solar", s.state.step];
});
test('"add fridge next" (no separator) → fridge added, step advanced', () => {
  const s = say("add fridge next");
  return [countOf(s, "fridge_freezer") === 1 && s.state.step === "timing_and_hours", `${s.state.step} · ${kinds(s)}`];
});
test('"add heater next" → custom "Heater" (not "Heater next"), step advanced', () => {
  const s = say("add heater next");
  const h = s.appliances[s.appliances.length - 1];
  return [h.name === "Heater" && s.state.step === "timing_and_hours", `${h.name} · ${s.state.step}`];
});
test('"theek hai, motor solar" → motor solar + step advanced', () => {
  const s = say("theek hai, motor solar");
  return [firstOf(s, "water_motor")?.simulatedWindow === "solar_daytime" && s.state.step === "timing_and_hours", s.state.step];
});
test("message ids stay sequential over a conversation, restart resets them", () => {
  let s = start();
  for (const t of ["2 ACs", "next", "motor solar", "next", "battery 90%"]) s = say(t, s);
  const ids = s.state.messages.map((m) => m.id);
  const restarted = say("start over", s);
  return [ids.every((id, i) => id === `msg_${i + 1}`) && ids.length === 11 && restarted.state.messages.length === 1 && restarted.appliances === s.appliances, ids.join(",")];
});

/* ------------------------------------------------------------------ */
/* Odd input                                                           */
/* ------------------------------------------------------------------ */
console.log("\nOdd input");

test("whitespace-only → the very same state, list and battery", () => {
  const from = say("2 ACs");
  const s = say("  \n\t  ", from);
  return s.state === from.state && s.appliances === from.appliances && s.battery === from.battery && s.result?.nextBillPatch === undefined;
});
test('punctuation-only "!!!" → appliances and battery unchanged', () => {
  const s = say("!!!");
  return same(s.appliances, base) && s.battery === 80 && s.result?.nextBillPatch === undefined;
});
test("very long input (6,000 chars) → capped user message, fast, no throw", () => {
  const t0 = performance.now();
  const s = say("AC 2h ".repeat(1000));
  const ms = performance.now() - t0;
  return [s.state.messages[1].text.length <= 500 && ms < 1000 && firstOf(s, "ac_inverter")?.simulatedHoursPerDay === 2, `${ms.toFixed(1)} ms`];
});
test('"add fan, " × 100 → many fans, all ids unique', () => {
  const s = say("add fan, ".repeat(100));
  const ids = s.appliances.map((a) => a.id);
  return [countOf(s, "fan") >= 40 && new Set(ids).size === ids.length, `${countOf(s, "fan")} fans`];
});
test('"AC ❄️ 2h" → emoji ignored, AC 2 h', () => firstOf(say("AC ❄️ 2h"), "ac_inverter")?.simulatedHoursPerDay === 2);

/* ------------------------------------------------------------------ */
/* Empty appliance list                                                */
/* ------------------------------------------------------------------ */
console.log("\nEmpty appliance list");

test("empty list: remove / count / timing / battery / summary never throw and behave", () => {
  const from = { appliances: [] as ApplianceConfig[] };
  const remove = say("remove AC", from);
  const two = say("2 ACs", from);
  const timed = say("AC 2h", from);
  const motor = say("motor solar", from);
  const zero = say("0 fans", from);
  const nahi = say("geyser nahi hai", from);
  const another = say("add another ac", from);
  const summary = say("summary", from);
  const battery = say("battery 90%", from);
  const ok =
    remove.appliances.length === 0 && !didNotCatch(remove) &&
    countOf(two, "ac_inverter") === 2 &&
    timed.appliances.length === 1 && timed.appliances[0].simulatedHoursPerDay === 2 &&
    firstOf(motor, "water_motor")?.simulatedWindow === "solar_daytime" &&
    zero.appliances.length === 0 && nahi.appliances.length === 0 &&
    countOf(another, "ac_inverter") === 1 &&
    botText(summary).includes("No appliances") && battery.battery === 90;
  return [ok, [remove, two, timed, motor, zero, nahi, another].map((s) => s.appliances.length).join(",")];
});

/* ------------------------------------------------------------------ */
/* Custom names that contain preset or battery words                   */
/* ------------------------------------------------------------------ */
console.log("\nCustom appliance names");

test('"bedroom ac 2h" → only the custom Bedroom AC changes', () => {
  const s = say("bedroom ac 2h", { appliances: withBedroom });
  return [byId(s, bedroomAc.id)?.simulatedHoursPerDay === 2 && byId(s, "ac_inverter")?.simulatedHoursPerDay === 3, `${show(byId(s, bedroomAc.id))} · ${show(byId(s, "ac_inverter"))}`];
});
test('"remove bedroom ac" → only the custom Bedroom AC is removed', () => {
  const s = say("remove bedroom ac", { appliances: withBedroom });
  return [byId(s, bedroomAc.id) === undefined && byId(s, "ac_inverter") !== undefined && s.appliances.length === base.length, kinds(s)];
});
test('"ac 2h" with a custom Bedroom AC → every AC (kind match) runs 2 h', () => {
  const s = say("ac 2h", { appliances: withBedroom });
  return byId(s, bedroomAc.id)?.simulatedHoursPerDay === 2 && byId(s, "ac_inverter")?.simulatedHoursPerDay === 2;
});
test('custom "TV" (2 letters): "tv solar" moves it, "remove tv" removes it', () => {
  const tvId = withTv[withTv.length - 1].id;
  const moved = say("tv solar", { appliances: withTv });
  const removed = say("remove tv", { appliances: withTv });
  return [byId(moved, tvId)?.simulatedWindow === "solar_daytime" && byId(removed, tvId) === undefined && removed.appliances.length === base.length, `${botText(moved).split("\n")[0]} · ${botText(removed).split("\n")[0]}`];
});
test('custom "Battery charger": "remove battery charger" removes it, bill untouched', () => {
  const s = say("remove battery charger", { appliances: withCharger });
  return [byId(s, charger.id) === undefined && s.result?.nextBillPatch === undefined && s.battery === 80, botText(s).split("\n")[0]];
});
test('custom "Battery charger": "battery charger solar" moves it, bill untouched', () => {
  const s = say("battery charger solar", { appliances: withCharger });
  return [byId(s, charger.id)?.simulatedWindow === "solar_daytime" && s.result?.nextBillPatch === undefined, botText(s).split("\n")[0]];
});
test('"add custom ups 0.3 kw" → a custom appliance, no battery-capacity patch', () => {
  const s = say("add custom ups 0.3 kw");
  const u = s.appliances[s.appliances.length - 1];
  return [s.appliances.length === base.length + 1 && u.icon === "Plug" && u.currentKw === 0.3 && s.result?.nextBillPatch === undefined, `${show(u)} · ${JSON.stringify(s.result?.nextBillPatch)}`];
});

/* ------------------------------------------------------------------ */
/* Quick replies generated by the engine                               */
/* ------------------------------------------------------------------ */
console.log("\nQuick replies: every chip changes something or advances the step");

function chipProblems(s: Session): string[] {
  const problems: string[] = [];
  const chips = lastBot(s).quickReplies ?? [];
  if (chips.length === 0) problems.push("no chips");
  for (const q of chips) {
    const r = say(q.value, s);
    const pendingBefore = s.state.pendingApplianceId;
    const kwChip = /^(\d+(?:\.\d+)?) kw$/.exec(q.value);
    const confirmedKw = kwChip !== null && pendingBefore !== undefined && byId(r, pendingBefore)?.currentKw === Number(kwChip[1]);
    const effective =
      !same(r.appliances, s.appliances) ||
      r.battery !== s.battery ||
      r.result?.nextBillPatch !== undefined ||
      r.state.step !== s.state.step ||
      (q.value === "summary" && botText(r).includes("Here's your current setup")) ||
      confirmedKw;
    if (didNotCatch(r)) problems.push(`"${q.value}" not understood`);
    else if (!effective) problems.push(`"${q.value}" changed nothing: ${botText(r).split("\n")[0]}`);
  }
  return problems;
}

const chipScenarios: [string, Session[]][] = [
  ["KE hero, battery 80%", walk(hero, base, 80)],
  ["KE hero, battery 90%", walk(hero, base, 90)],
  ["KE hero, battery 30%", walk(hero, base, 30)],
  ["KE hero, battery 100%", walk(hero, base, 100)],
  ["WAPDA standard", walk(wapda, base)],
  ["KE, no battery", walk(noBatteryHero, base)],
  ["KE summer", walk(summerKe, base)],
  ["WAPDA custom peak 17–21", walk(customPeakWapda, base)],
  ["KE, empty list", walk(hero, [])],
  ["WAPDA, empty list", walk(wapda, [])],
  ["custom-only list (Heater, TV)", walk(hero, [heaterPeak, tvPeak])],
  ["custom Bedroom AC", walk(hero, withBedroom)],
  ["custom Battery charger", walk(hero, withCharger)],
  ["two ACs", walk(hero, say("2 ACs").appliances)],
  ["kW question", [say("add water dispenser")]],
  ["after motor solar", [say("motor solar", walk(hero, base)[1])]],
  ["after removing geyser, iron, washer", [say("remove geyser, remove iron, remove washer")]],
];
for (const [name, sessions] of chipScenarios) {
  sessions.forEach((s, i) => {
    test(`[${name}] step ${i + 1} (${s.state.step}) chips`, () => {
      const problems = chipProblems(s);
      return [problems.length === 0, problems.join(" | ")];
    });
  });
}

/* ------------------------------------------------------------------ */
/* Many adds & removes                                                 */
/* ------------------------------------------------------------------ */
console.log("\nUnique ids after many adds / removes");

test("40 chained adds / removes / counts → ids and names always unique, pending always valid", () => {
  const ops = [
    "add fan", "add fan", "remove fan", "2 ACs", "ek aur AC", "ek ac hata do", "add heater 1kw", "add heater 1kw", "remove heater",
    "add water dispenser", "0.3 kw", "fan x4", "1 fan", "add another fan", "3 ACs", "0 ac", "add ac", "add 2 more acs", "remove 2 acs",
    "add custom pump 1kw", "add custom pump 1kw", "remove pump", "add deep freezer", "add deep freezer", "remove deep freezer",
    "teen pankhe", "add tv 0.1 kw", "remove tv", "add tv 0.1 kw", "2 tvs", "remove 1 tv", "add fridge", "fridge x3", "0 fridge",
    "add fridge", "add water dispenser", "remove water dispenser", "add fan", "5 fans", "2 fans",
  ];
  let s = start();
  const problems: string[] = [];
  for (const op of ops) {
    s = say(op, s);
    const ids = s.appliances.map((a) => a.id);
    const names = s.appliances.map((a) => a.name);
    if (new Set(ids).size !== ids.length) problems.push(`duplicate id after "${op}"`);
    if (new Set(names).size !== names.length) problems.push(`duplicate name after "${op}"`);
    const pending = s.state.pendingApplianceId;
    if (pending !== undefined && byId(s, pending) === undefined) problems.push(`dangling pending after "${op}"`);
  }
  return [problems.length === 0 && countOf(s, "fan") === 2, problems.join(" | ") || kinds(s)];
});

/* ------------------------------------------------------------------ */
/* Seeded fuzz                                                         */
/* ------------------------------------------------------------------ */
console.log("\nSeeded conversation fuzz");

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const FRAGMENTS = [
  "add", "remove", "no", "nahi hai", "bhi hai", "another", "ek aur", "do", "teen", "2", "3", "0", "x2", "ac", "ACs", "fan", "pankhe",
  "motor", "iron", "istri", "geyser", "fridge", "deep freezer", "washing machine", "microwave", "heater", "tv", "battery", "solar",
  "peak", "off peak", "non-peak", "raat", "subah", "dopahar", "7 baje", "9 baje", "1pm", "13:30", "2h", "5 hours", "30 hours",
  "-2 hours", "1.5 kw", "0 kw", "999 kw", "300 w", "1 hp", "1.5 ton", "90%", "150%", "-10%", "5 kwh", "full", "half", "usually",
  "daily", "a day", "din mein", "next", "theek hai", "summary", "help", "?", ",", "and", "aur", "then", "custom", "from peak",
  "peak se", "hatao", "drop", "more", "+1", "1,500 w", "exported 200 units", "restart", "what do I do", HUGE.slice(0, 30),
];
test("300 chained random messages on three bills → no throw", () => {
  const rand = mulberry32(20261208);
  const bills = [hero, wapda, summerKe];
  const errors: string[] = [];
  let s = start();
  for (let i = 0; i < 300; i += 1) {
    if (i % 100 === 0) s = start(bills[i / 100], s.appliances, s.battery);
    const n = 1 + Math.floor(rand() * 6);
    const message = Array.from({ length: n }, () => FRAGMENTS[Math.floor(rand() * FRAGMENTS.length)]).join(" ");
    try {
      s = say(message, s);
    } catch (error) {
      errors.push(`"${message}": ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return [errors.length === 0, errors.slice(0, 3).join(" | ")];
});

/* ------------------------------------------------------------------ */
/* Global checks over every call made above                            */
/* ------------------------------------------------------------------ */
console.log("\nGlobal checks over every engine call");

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const v of Object.values(value)) deepFreeze(v);
  }
  return value;
}

function invariantProblems(params: ProcessIntakeParams, r: ProcessIntakeResult): string[] {
  const out: string[] = [];
  const ids = new Set<string>();
  for (const a of r.nextAppliances) {
    if (ids.has(a.id)) out.push(`duplicate id ${a.id}`);
    ids.add(a.id);
    const nums = [a.defaultKw, a.currentKw, a.minKw, a.maxKw, a.baselineHoursPerDay, a.simulatedHoursPerDay, a.minHours, a.maxHours, a.daysPerMonth];
    if (!nums.every(Number.isFinite)) out.push(`non-finite number on ${a.id}`);
    if (!(a.currentKw > 0) || a.currentKw > SANE_MAX_KW) out.push(`kW ${a.currentKw} out of range on ${a.id}`);
    if (a.minKw > a.currentKw || a.currentKw > a.maxKw) out.push(`kW outside slider on ${a.id}`);
    for (const h of [a.baselineHoursPerDay, a.simulatedHoursPerDay]) {
      if (h < a.minHours || h > a.maxHours || h < 0 || h > 24) out.push(`hours ${h} outside slider on ${a.id}`);
    }
    if (a.maxHours > 24 || a.minHours < 0) out.push(`hour slider out of 0–24 on ${a.id}`);
  }
  const pending = r.nextState.pendingApplianceId;
  if (pending !== undefined && !ids.has(pending)) out.push(`pending ${pending} missing`);
  if (!(r.nextBatteryAllocation >= 0 && r.nextBatteryAllocation <= 100)) out.push(`battery ${r.nextBatteryAllocation}`);
  for (const [k, v] of Object.entries(r.nextBillPatch ?? {})) {
    if (typeof v !== "number" || !Number.isFinite(v) || v < 0) out.push(`patch ${k}=${String(v)}`);
  }
  const messages = r.nextState.messages;
  if (!messages.every((m, i) => m.id === `msg_${i + 1}`)) out.push("message ids not sequential");
  for (const m of messages) {
    const qr = m.quickReplies ?? [];
    if (qr.length > 6) out.push(`${m.id}: ${qr.length} chips`);
    if (!qr.every((q, i) => q.id === `${m.id}_qr_${i}` && q.value.trim() !== "" && q.label.trim() !== "")) out.push(`${m.id}: bad chip`);
  }
  if (params.userText.trim() !== "" && messages.length > 1) {
    const user = messages[messages.length - 2];
    if (user.role === "user" && user.text.length > 500) out.push("user text not capped");
  }
  return out;
}

{
  const total = calls.length;
  const nondeterministic: string[] = [];
  const frozenDiffs: string[] = [];
  const invariantFails: string[] = [];
  const simFails: string[] = [];
  for (const { params, result } of calls) {
    const tag = `"${params.userText.slice(0, 40)}"`;
    try {
      if (!same(processIntakeUserReply(params), result)) nondeterministic.push(tag);
    } catch (error) {
      nondeterministic.push(`${tag} threw ${String(error)}`);
    }
    try {
      const frozen = deepFreeze(JSON.parse(JSON.stringify(params)) as ProcessIntakeParams);
      if (!same(processIntakeUserReply(frozen), result)) frozenDiffs.push(tag);
    } catch (error) {
      frozenDiffs.push(`${tag} threw ${String(error)}`);
    }
    for (const p of invariantProblems(params, result)) invariantFails.push(`${tag}: ${p}`);
    const bill = result.nextBillPatch ? { ...params.bill, ...result.nextBillPatch } : params.bill;
    for (const [solarPolicy, slabCalcMode] of [["net_billing_2026", "slab_wide"], ["legacy_net_metering", "marginal_rate"]] as const) {
      try {
        const sim = runBillSimulation({ bill, appliances: result.nextAppliances, solarPolicy, slabCalcMode, batteryPeakAllocationPercent: result.nextBatteryAllocation });
        if (!Number.isFinite(sim.simulated.totalBillPkr) || !Number.isFinite(sim.monthlyEnergySavingsRange.likely)) simFails.push(`${tag}: non-finite result`);
      } catch (error) {
        simFails.push(`${tag} threw ${String(error)}`);
      }
    }
  }
  check(`purity: no input mutated across ${total} calls`, purityViolations.length === 0, purityViolations.slice(0, 3).join(" | "));
  check(`purity: deep-frozen inputs give identical output (${total} calls)`, frozenDiffs.length === 0, frozenDiffs.slice(0, 3).join(" | "));
  check(`determinism: same input twice → deep-equal output (${total} calls)`, nondeterministic.length === 0, nondeterministic.slice(0, 3).join(" | "));
  check(`invariants: unique ids, finite in-range numbers, valid pending, sequential message ids (${total} calls)`, invariantFails.length === 0, invariantFails.slice(0, 4).join(" | "));
  check(`runBillSimulation never throws and stays finite on any resulting list (${total * 2} runs)`, simFails.length === 0, simFails.slice(0, 3).join(" | "));
  check("shared fixtures (SAMPLE_BILLS, DEFAULT_APPLIANCES) unchanged", JSON.stringify({ bills: SAMPLE_BILLS, base }) === sharedSnapshot);
}

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
