/**
 * Verification script for the Usage Intake Bot engine.
 * Run: npx tsx scripts/verifyIntakeBot.ts   (exit code 1 on any failure)
 */

import { applianceKindOf, baseApplianceId } from "../src/data/appliancePresets";
import { DEFAULT_APPLIANCES } from "../src/data/appliances";
import { SAMPLE_BILLS } from "../src/data/sampleBills";
import { createInitialIntakeBot, processIntakeUserReply } from "../src/lib/intakeBotEngine";
import type { ProcessIntakeResult } from "../src/lib/intakeBotEngine";
import { runBillSimulation } from "../src/lib/tariffEngine";
import type { ApplianceConfig, AppliancePresetKey, BillData, BillIntakeMessage, IntakeBotState } from "../src/types/bijli";

let passed = 0;
let failed = 0;
function check(label: string, ok: boolean, detail = ""): void {
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${!ok && detail ? ` — ${detail}` : ""}`);
  if (ok) passed += 1;
  else failed += 1;
}

const hero = SAMPLE_BILLS[0];
const base = DEFAULT_APPLIANCES;
const snapshot = JSON.stringify({ hero, base, bills: SAMPLE_BILLS });
const initial = createInitialIntakeBot(hero, base);
const initialSnapshot = JSON.stringify(initial);

interface Session {
  state: IntakeBotState;
  appliances: ApplianceConfig[];
  battery: number;
  bill: BillData;
  result: ProcessIntakeResult;
}

function say(text: string, from: Partial<Omit<Session, "result">> = {}): Session {
  const state = from.state ?? initial;
  const appliances = from.appliances ?? base;
  const battery = from.battery ?? 80;
  const bill = from.bill ?? hero;
  const result = processIntakeUserReply({ state, userText: text, bill, appliances, batteryAllocation: battery });
  return {
    state: result.nextState,
    appliances: result.nextAppliances,
    battery: result.nextBatteryAllocation,
    bill: result.nextBillPatch ? { ...bill, ...result.nextBillPatch } : bill,
    result,
  };
}

const ofKind = (list: readonly ApplianceConfig[], kind: AppliancePresetKey): ApplianceConfig[] =>
  list.filter((a) => applianceKindOf(a) === kind);
const lastBot = (s: Session): BillIntakeMessage => s.state.messages[s.state.messages.length - 1];
const summaryOf = (s: Session): string => lastBot(s).appliedSummary ?? "";
const didNotCatch = (s: Session): boolean => lastBot(s).text.includes("didn't catch");

// --- Initial message -------------------------------------------------------
console.log("\nInitial message");
{
  const m = initial.messages[0];
  check("starts at appliances_and_count with one bot message", initial.step === "appliances_and_count" && initial.messages.length === 1 && m.role === "bot");
  check("bill summary: provider, month, units, split, solar, battery, total", ["K-Electric", "Nov 2026", "640 units", "210 peak / 430 off-peak", "380 solar units exported", "5 kWh battery", "Rs. 34,850"].every((t) => m.text.includes(t)), m.text);
  check("lists current appliances and asks the step-1 question", m.text.includes("Electric Iron") && m.text.includes("Which appliances do you have, and how many?"));
  const qr = m.quickReplies ?? [];
  check("quick replies: 1..6, ids msg_1_qr_<i>, includes 2 ACs and next", qr.length > 0 && qr.length <= 6 && qr[0].id === "msg_1_qr_0" && qr.some((q) => q.value === "2 acs") && qr.some((q) => q.value === "next"), JSON.stringify(qr));
  const wapda = createInitialIntakeBot(SAMPLE_BILLS[1], []);
  check("WAPDA label, no solar/battery lines, empty list handled", wapda.messages[0].text.includes("WAPDA / DISCO") && !wapda.messages[0].text.includes("exported") && wapda.messages[0].text.includes("empty"));
}

// --- Adding ----------------------------------------------------------------
console.log("\nAdding appliances");
{
  const s = say("add fridge 0.25kw 24h off-peak");
  const f = ofKind(s.appliances, "fridge_freezer");
  check("add fridge 0.25kw 24h off-peak", f.length === 1 && f[0].currentKw === 0.25 && f[0].simulatedHoursPerDay === 24 && f[0].simulatedWindow === "off_peak", JSON.stringify(f));
  check("…baseline equals simulated", f.length === 1 && f[0].baselineHoursPerDay === 24 && f[0].baselineWindow === "off_peak");
  check("…message ids continue (msg_2 user, msg_3 bot) with appliedSummary", s.state.messages.length === 3 && s.state.messages[1].id === "msg_2" && s.state.messages[1].role === "user" && lastBot(s).id === "msg_3" && summaryOf(s).startsWith("Added Fridge / Freezer (0.25 kW × 24 h/day, Off-Peak)"), summaryOf(s));
}
{
  const s = say("add another ac");
  const acs = ofKind(s.appliances, "ac_inverter");
  const clone = acs[1];
  check("add another ac → 2 ACs", acs.length === 2);
  check("…clone simulated = baseline", clone !== undefined && clone.simulatedHoursPerDay === clone.baselineHoursPerDay && clone.simulatedWindow === clone.baselineWindow && clone.id === "ac_inverter__2");
}
{
  const s = say("add deep freezer");
  check("add deep freezer → deep_freezer kind (not fridge)", ofKind(s.appliances, "deep_freezer").length === 1 && ofKind(s.appliances, "fridge_freezer").length === 0);
}
{
  const s = say("add 2 fans");
  check("add 2 fans → two fans", ofKind(s.appliances, "fan").length === 2);
  check("add 2 more acs → 3 ACs (clones)", ofKind(say("add 2 more acs").appliances, "ac_inverter").length === 3);
  check("fan x2 → 2 fans", ofKind(say("fan x2").appliances, "fan").length === 2);
  const t = say("add 2 ton ac");
  const ac = t.appliances[t.appliances.length - 1];
  check("add 2 ton ac → 1.86 kW, 2-Ton Inverter AC", ac.currentKw === 1.86 && ac.name === "2-Ton Inverter AC", `${ac.name} ${ac.currentKw}`);
}

// --- Removing --------------------------------------------------------------
console.log("\nRemoving appliances");
for (const [text, kind] of [
  ["remove geyser", "electric_geyser"],
  ["delete washing machine", "washing_machine"],
  ["no iron", "electric_iron"],
  ["geyser nahi hai", "electric_geyser"],
] as const) {
  const s = say(text);
  check(`${text} → removed`, ofKind(s.appliances, kind).length === 0 && s.appliances.length === base.length - 1 && summaryOf(s).startsWith("Removed"), summaryOf(s));
}
{
  const s = say("remove microwave");
  check("removing an absent appliance → no change, says so", s.appliances === base && !lastBot(s).appliedSummary && lastBot(s).text.includes("no Microwave"));
}

// --- Counts ----------------------------------------------------------------
console.log("\nCounts");
{
  const two = say("2 ACs");
  check("2 ACs → exactly 2 AC instances", ofKind(two.appliances, "ac_inverter").length === 2);
  const doAc = say("do AC");
  check("do AC → exactly 2 AC instances", ofKind(doAc.appliances, "ac_inverter").length === 2);
  const one = say("1 ac", two);
  const acs = ofKind(one.appliances, "ac_inverter");
  check("then 1 ac → back to 1 (latest-added removed)", acs.length === 1 && acs[0].id === "ac_inverter");
  const fans = say("teen pankhe");
  check("teen pankhe → 3 fans", ofKind(fans.appliances, "fan").length === 3);
  const ekAur = say("ek aur AC");
  check("ek aur AC → +1 AC", ofKind(ekAur.appliances, "ac_inverter").length === 2);
  const hata = say("ek ac hata do", two);
  check("ek ac hata do (from 2) → 1 AC", ofKind(hata.appliances, "ac_inverter").length === 1);
}

// --- Timing & hours --------------------------------------------------------
console.log("\nTiming & hours");
for (const text of ["motor at 1pm", "motor solar", "motor dopahar 1 baje"]) {
  const s = say(text);
  const motor = ofKind(s.appliances, "water_motor")[0];
  check(`${text} → solar_daytime`, motor.simulatedWindow === "solar_daytime" && motor.baselineWindow === "active_peak", motor.simulatedWindow);
}
{
  const s = say("iron 1 hr off-peak");
  const iron = ofKind(s.appliances, "electric_iron")[0];
  check("iron 1 hr off-peak → 1 h + off_peak", iron.simulatedHoursPerDay === 1 && iron.simulatedWindow === "off_peak");
  const g = say("AC 2 ghante");
  check("AC 2 ghante → 2 h", ofKind(g.appliances, "ac_inverter")[0].simulatedHoursPerDay === 2);
  const d = say("AC 5 hours a day");
  const ac = ofKind(d.appliances, "ac_inverter")[0];
  check("AC 5 hours a day → 5 h, window unchanged", ac.simulatedHoursPerDay === 5 && ac.simulatedWindow === "active_peak" && ac.maxHours >= 5);
  const night = say("motor 9 baje raat");
  check("motor 9 baje raat → 9 PM is peak on KE winter", ofKind(night.appliances, "water_motor")[0].simulatedWindow === "active_peak");
  const avoid = say("AC peak mein nahi");
  const ac2 = ofKind(avoid.appliances, "ac_inverter");
  check("AC peak mein nahi → kept, moved off-peak (not removed)", ac2.length === 1 && ac2[0].simulatedWindow === "off_peak");
  const avoidHai = ofKind(say("AC peak mein nahi hai").appliances, "ac_inverter");
  check("AC peak mein nahi hai → kept, moved off-peak", avoidHai.length === 1 && avoidHai[0].simulatedWindow === "off_peak");
}
{
  const s = say("AC usually 5h peak");
  const ac = ofKind(s.appliances, "ac_inverter")[0];
  check("usually → baseline hours set too", ac.baselineHoursPerDay === 5 && ac.simulatedHoursPerDay === 5 && ac.baselineWindow === "active_peak");
  const m = say("motor usually solar");
  const motor = ofKind(m.appliances, "water_motor")[0];
  check("usually → baseline window set too", motor.baselineWindow === "solar_daytime" && motor.simulatedWindow === "solar_daytime");
}

// --- Custom & pending ------------------------------------------------------
console.log("\nCustom appliances & pending questions");
{
  const s = say("add heater 2kw 3h peak");
  const h = s.appliances[s.appliances.length - 1];
  check("add heater 2kw 3h peak → custom Heater", h.name === "Heater" && h.icon === "Plug" && h.id.startsWith("custom_") && h.currentKw === 2 && h.simulatedHoursPerDay === 3 && h.simulatedWindow === "active_peak" && h.baselineWindow === "active_peak", JSON.stringify(h));
  check("…kW given, so no pending question", s.state.pendingApplianceId === undefined);
  const named = say("heater 1h", s);
  check("named custom appliance targets only it", named.appliances.find((a) => a.id === h.id)?.simulatedHoursPerDay === 1);
}
{
  const s = say("add custom pump 1.5kw");
  const p = s.appliances[s.appliances.length - 1];
  check("add custom pump 1.5kw → custom, not a motor", p.id.startsWith("custom_") && p.icon === "Plug" && p.currentKw === 1.5 && s.appliances.filter((a) => baseApplianceId(a.id) === "water_motor").length === 1, JSON.stringify(p));
}
{
  const ask = say("add water dispenser");
  const d = ask.appliances[ask.appliances.length - 1];
  const qr = lastBot(ask).quickReplies ?? [];
  check("add water dispenser → asks for kW", d.name === "Water dispenser" && ask.state.pendingApplianceId === d.id && qr.map((q) => q.value).join("|") === "0.1 kw|0.5 kw|1 kw|2 kw", JSON.stringify(qr));
  const kw = say("0.1 kw", ask);
  check("0.1 kw applies to the pending appliance", kw.appliances.find((a) => a.id === d.id)?.currentKw === 0.1);
  const bare = say("0.5", ask);
  check("bare 0.5 applies as kW", bare.appliances.find((a) => a.id === d.id)?.currentKw === 0.5);
  const other = say("motor solar", kw);
  check("naming another appliance clears pending", other.state.pendingApplianceId === undefined);
}

// --- Battery & solar -------------------------------------------------------
console.log("\nBattery & solar");
{
  check("battery 90% → 90", say("battery 90%").battery === 90);
  check("battery 150% → 100", say("battery 150%").battery === 100);
  check("battery 87% → 85 (nearest 5)", say("battery 87%").battery === 85);
  check("battery full → 100", say("battery full").battery === 100);
  const noCap = { ...hero, batteryCapacityKwh: 0 };
  const cap = say("battery 5 kwh", { bill: noCap });
  check("battery 5 kwh → nextBillPatch.batteryCapacityKwh 5", cap.result.nextBillPatch?.batteryCapacityKwh === 5);
  const none = say("no battery");
  check("no battery → capacity 0", none.result.nextBillPatch?.batteryCapacityKwh === 0);
  const warn = say("battery 90%", { bill: noCap });
  check("allocation without capacity → still set, with a note", warn.battery === 90 && lastBot(warn).text.includes("no battery capacity"));
  const solar = say("no solar");
  check("no solar → unitsExportedSolar 0", solar.result.nextBillPatch?.unitsExportedSolar === 0);
  const exp = say("exported 250 units");
  check("exported 250 units → 250", exp.result.nextBillPatch?.unitsExportedSolar === 250);
  check("no patch when the bill does not change", say("add fridge").result.nextBillPatch === undefined);
}

// --- Multi-clause, nav, misc -----------------------------------------------
console.log("\nMulti-clause, navigation & misc");
{
  const s = say("add fridge, remove geyser, battery 90%");
  const sum = summaryOf(s);
  check("multi-clause applies all three", ofKind(s.appliances, "fridge_freezer").length === 1 && ofKind(s.appliances, "electric_geyser").length === 0 && s.battery === 90);
  check("…appliedSummary mentions all", sum.includes("Added Fridge / Freezer") && sum.includes("Removed Electric Geyser / Heating Rod") && sum.includes("Battery allocation → 90%") && sum.split(" · ").length === 3, sum);
  const andNext = say("add fridge, next");
  check("changes + nav: applies then advances", andNext.state.step === "timing_and_hours" && ofKind(andNext.appliances, "fridge_freezer").length === 1);
}
{
  let s = say("next");
  check("next → timing_and_hours (peak shown)", s.state.step === "timing_and_hours" && lastBot(s).text.includes("6:00 PM – 10:00 PM"), lastBot(s).text);
  s = say("next", s);
  check("next → battery_and_solar", s.state.step === "battery_and_solar" && lastBot(s).text.includes("5 kWh battery reserves 80%"));
  s = say("next", s);
  check("next → refinement", s.state.step === "refinement" && lastBot(s).text.startsWith("Great, next step.\nAll set."));
  s = say("next", s);
  check("refinement stays refinement", s.state.step === "refinement");
  check("theek hai counts as nav", say("theek hai").state.step === "timing_and_hours");
}
{
  const s = say("blah blah");
  check("blah blah → no change, no appliedSummary", s.appliances === base && s.battery === 80 && !lastBot(s).appliedSummary && didNotCatch(s) && s.result.nextBillPatch === undefined);
  const blank = say("   ");
  check("whitespace-only → inputs returned unchanged", blank.state === initial && blank.appliances === base && blank.battery === 80);
  const sum = say("summary");
  check("summary → lists appliances and battery", lastBot(sum).text.includes("1 HP Water Motor — 0.75 kW × 1 h/day, Peak") && lastBot(sum).text.includes("80% reserved") && !lastBot(sum).appliedSummary);
  check("help → examples", lastBot(say("help")).text.includes("teen pankhe") && lastBot(say("?")).text.includes("battery 90%"));
  const moved = say("motor solar");
  const restart = say("start over", moved);
  check("start over → fresh initial state, appliances unchanged", restart.state.messages.length === 1 && restart.state.step === "appliances_and_count" && restart.appliances === moved.appliances);
  const long = say(`add fridge ${"x".repeat(600)}`);
  check("text capped at 500 chars", long.state.messages[1].text.length <= 500);
}

// --- Quick replies are parseable -------------------------------------------
console.log("\nQuick replies parse");
{
  const steps: Session[] = [say("hello")];
  steps.push(say("next", steps[0]));
  steps.push(say("next", steps[1]));
  steps.push(say("next", steps[2]));
  steps.push(say("next", { bill: SAMPLE_BILLS[1], state: steps[0].state }));
  steps.push(say("next", { bill: SAMPLE_BILLS[1], state: steps[4].state }));
  for (const s of steps) {
    for (const q of lastBot(s).quickReplies ?? []) {
      const r = say(q.value, s);
      check(`[${s.state.step}] chip "${q.label}" → "${q.value}" is understood`, !didNotCatch(r), lastBot(r).text);
    }
  }
}

// --- Savings & purity ------------------------------------------------------
console.log("\nSavings & purity");
{
  const before = runBillSimulation({ bill: hero, appliances: base, solarPolicy: "net_billing_2026", slabCalcMode: "slab_wide", batteryPeakAllocationPercent: 80 });
  const s = say("motor solar");
  const after = runBillSimulation({ bill: s.bill, appliances: s.appliances, solarPolicy: "net_billing_2026", slabCalcMode: "slab_wide", batteryPeakAllocationPercent: s.battery });
  check("motor solar increases likely savings", after.monthlyEnergySavingsRange.likely > before.monthlyEnergySavingsRange.likely, `${before.monthlyEnergySavingsRange.likely} → ${after.monthlyEnergySavingsRange.likely}`);
  const added = say("add fridge, add another ac, add heater 2kw 3h peak");
  const addedSim = runBillSimulation({ bill: hero, appliances: added.appliances, solarPolicy: "net_billing_2026", slabCalcMode: "slab_wide", batteryPeakAllocationPercent: 80 });
  check("adding appliances alone never changes the bill", addedSim.monthlyEnergySavingsRange.likely === before.monthlyEnergySavingsRange.likely);
  check("inputs not mutated (bills, appliances, initial state)", JSON.stringify({ hero, base, bills: SAMPLE_BILLS }) === snapshot && JSON.stringify(initial) === initialSnapshot);
}

// --- Lists share trailing values ("motor and iron solar") -------------------
console.log("\nLists share trailing values");
{
  const winOf = (s: Session, kind: AppliancePresetKey) => ofKind(s.appliances, kind).map((a) => a.simulatedWindow);
  const hoursOf = (s: Session, kind: AppliancePresetKey) => ofKind(s.appliances, kind).map((a) => a.simulatedHoursPerDay);

  const both = say("motor and iron solar");
  check("'motor and iron solar' moves BOTH to solar", winOf(both, "water_motor").every((w) => w === "solar_daytime") && winOf(both, "electric_iron").every((w) => w === "solar_daytime"), summaryOf(both));
  const urdu = say("AC aur geyser 2 ghante");
  check("'AC aur geyser 2 ghante' sets both to 2 h", hoursOf(urdu, "ac_inverter").every((h) => h === 2) && hoursOf(urdu, "electric_geyser").every((h) => h === 2), summaryOf(urdu));
  const oxford = say("motor, iron and washing machine off-peak");
  check("'motor, iron and washing machine off-peak' moves all three", ["water_motor", "electric_iron", "washing_machine"].every((k) => winOf(oxford, k as AppliancePresetKey).every((w) => w === "off_peak")), summaryOf(oxford));
  const amp = say("motor & iron solar");
  check("'&' joins a list too", winOf(amp, "water_motor")[0] === "solar_daytime" && winOf(amp, "electric_iron")[0] === "solar_daytime");
  const commaOnly = say("ac, geyser, iron 2h");
  check("comma-only list keeps values on the last item ('ac, geyser, iron 2h')", hoursOf(commaOnly, "electric_iron")[0] === 2 && hoursOf(commaOnly, "ac_inverter")[0] === 3 && hoursOf(commaOnly, "electric_geyser")[0] === 1, summaryOf(commaOnly));
  const thenJoin = say("motor then iron solar");
  check("'then' is a sequence, not a list: motor keeps its window", winOf(thenJoin, "water_motor")[0] === "active_peak" && winOf(thenJoin, "electric_iron")[0] === "solar_daytime");
  const negated = say("geyser and iron nahi");
  check("'geyser and iron nahi' still only removes the iron", ofKind(negated.appliances, "electric_iron").length === 0 && ofKind(negated.appliances, "electric_geyser").length === 1);
  const avoid = say("motor aur iron peak mein nahi");
  check("'motor aur iron peak mein nahi' keeps both, moves both off-peak", winOf(avoid, "water_motor")[0] === "off_peak" && winOf(avoid, "electric_iron")[0] === "off_peak" && ofKind(avoid.appliances, "electric_iron").length === 1, summaryOf(avoid));
  const countList = say("2 acs and fan solar");
  check("a counted item is not a bare mention: '2 acs and fan solar' → 2 ACs (still peak), fan solar", ofKind(countList.appliances, "ac_inverter").length === 2 && winOf(countList, "ac_inverter").every((w) => w === "active_peak") && winOf(countList, "fan")[0] === "solar_daytime", summaryOf(countList));
  const addList = say("add fridge and fan");
  check("'add fridge and fan' still adds both", ofKind(addList.appliances, "fridge_freezer").length === 1 && ofKind(addList.appliances, "fan").length === 1);
}

// --- Relative hours ("1 ghanta kam", "2 more hours") -------------------------
console.log("\nRelative hours");
{
  const acHours = (s: Session) => ofKind(s.appliances, "ac_inverter").map((a) => a.simulatedHoursPerDay);
  const kam = say("AC 1 ghanta kam");
  check("'AC 1 ghanta kam' → 3 h becomes 2 h", acHours(kam)[0] === 2 && /2 h\/day \(−1 h\)/.test(summaryOf(kam)), summaryOf(kam));
  const more = say("AC 2 more hours");
  check("'AC 2 more hours' → 5 h", acHours(more)[0] === 5 && ofKind(more.appliances, "ac_inverter").length === 1, summaryOf(more));
  const after = say("ac 2 hours more");
  check("'ac 2 hours more' → 5 h", acHours(after)[0] === 5);
  const less = say("AC 1 hour less");
  check("'AC 1 hour less' → 2 h", acHours(less)[0] === 2);
  const zyada = say("AC ek ghanta zyada");
  check("'AC ek ghanta zyada' → 4 h", acHours(zyada)[0] === 4);
  const reduceBy = say("reduce AC by 1 hour");
  check("'reduce AC by 1 hour' → 2 h", acHours(reduceBy)[0] === 2, summaryOf(reduceBy));
  const increaseBy = say("increase the AC by 2 hours");
  check("'increase the AC by 2 hours' → 5 h", acHours(increaseBy)[0] === 5);
  const dropBy = say("drop AC by 1 hour");
  check("'drop AC by 1 hour' trims (does not remove) → 2 h", acHours(dropBy)[0] === 2 && ofKind(dropBy.appliances, "ac_inverter").length === 1);
  const reduceTo = say("reduce AC to 2 hours");
  check("'reduce AC to 2 hours' is absolute → 2 h", acHours(reduceTo)[0] === 2);
  const floor = say("motor 5 hours less");
  check("relative change clamps at 0 h", ofKind(floor.appliances, "water_motor")[0].simulatedHoursPerDay === 0);
  const twoAcs = say("ac 1 hour less", say("2 acs"));
  check("relative change applies to every AC (3 → 2 each)", acHours(twoAcs).length === 2 && acHours(twoAcs).every((h) => h === 2), summaryOf(twoAcs));
  const noAc = say("ac 1 hour less", { appliances: base.filter((a) => a.id !== "ac_inverter") });
  check("relative change with no AC adds nothing", ofKind(noAc.appliances, "ac_inverter").length === 0 && /no AC/i.test(lastBot(noAc).text), lastBot(noAc).text);
  const vague = say("AC kam chalao");
  check("'AC kam chalao' asks by how many hours, changes nothing", acHours(vague)[0] === 3 && /how many hours/i.test(lastBot(vague).text), lastBot(vague).text);
  const keepsBaseline = say("AC 1 ghanta kam");
  check("relative change is a plan (baseline unchanged)", ofKind(keepsBaseline.appliances, "ac_inverter")[0].baselineHoursPerDay === 3);
  const savingsBefore = runBillSimulation({ bill: hero, appliances: base, solarPolicy: "self_consumption", slabCalcMode: "marginal_rate", batteryPeakAllocationPercent: 80 });
  const savingsAfter = runBillSimulation({ bill: hero, appliances: kam.appliances, solarPolicy: "self_consumption", slabCalcMode: "marginal_rate", batteryPeakAllocationPercent: 80 });
  check("'AC 1 ghanta kam' raises likely savings", savingsAfter.monthlyEnergySavingsRange.likely > savingsBefore.monthlyEnergySavingsRange.likely);
}

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
