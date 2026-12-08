/**
 * Builds the "Bijli Bachat" household routine and shareable WhatsApp messages
 * from the difference between baseline and simulated appliance state.
 *
 * Works with any appliance list (defaults, added presets, duplicates, custom, empty):
 * appliances are recognised by kind (`applianceKindOf`), not by a fixed id. Stock-named
 * appliances keep the standard phrasing; renamed/custom ones get their own name in the
 * same sentence. Identical tips (e.g. two motors shifted the same way) appear once.
 * Pure and deterministic.
 */

import { applianceKindOf, getPreset, isStockApplianceName, stripInstanceNumber } from "@/data/appliancePresets";
import { formatPkr, formatTime12h } from "@/lib/format";
import type {
  ActionPlan,
  ApplianceConfig,
  AppliancePresetKey,
  BillData,
  SimulationResult,
  UsageWindow,
} from "@/types/bijli";

const MIN_TIPS = 3;
const MAX_TIPS = 5;
const SOLAR_HOURS = "11:00 AM – 3:00 PM";
const BATTERY_TIP_MIN_ALLOCATION = 60;
/** Smaller cuts would print as "0.0 hr/day", so they get no tip. */
const MIN_CUT_HOURS = 0.05;
/** Appliances still in the peak at or above this simulated kW are named in the "heavy loads" tip. */
const HEAVY_LOAD_MIN_KW = 0.5;
const HEAVY_LOAD_MAX_LISTED = 4;
/** Name for a custom appliance whose name is blank (same default as createCustomAppliance). */
const CUSTOM_FALLBACK_NAME = "Custom appliance";

/** A phrase in English and Roman Urdu. */
interface Bilingual {
  en: string;
  ur: string;
}

/** One routine step in both languages. */
type PlanAction = Bilingual;

/** Example heavy loads, used only when the appliance list is empty. */
const FALLBACK_HEAVY_LOADS: Bilingual = {
  en: "iron, water motor, washing machine, geyser",
  ur: "istri, motor, washing machine, geyser",
};

/** Roman Urdu labels for stock-named appliances in the "heavy loads" tip. */
const SHORT_LABEL_UR: Record<AppliancePresetKey, string> = {
  ac_inverter: "AC",
  water_motor: "motor",
  electric_iron: "istri",
  washing_machine: "washing machine",
  electric_geyser: "geyser",
  fridge_freezer: "fridge",
  deep_freezer: "deep freezer",
  microwave_oven: "microwave",
  fan: "pankha",
};

const WINDOW_EN: Record<UsageWindow, string> = {
  solar_daytime: `daytime solar hours (${SOLAR_HOURS})`,
  off_peak: "off-peak hours (late night or early morning)",
  active_peak: "the evening peak",
};

const WINDOW_UR: Record<UsageWindow, string> = {
  solar_daytime: `dopahar ke solar time (${SOLAR_HOURS})`,
  off_peak: "off-peak time (raat der se ya subah sawere)",
  active_peak: "shaam ke peak time",
};

const PROVIDER_NAME: Record<BillData["provider"], string> = {
  "K-Electric": "K-Electric",
  WAPDA_DISCO: "WAPDA / DISCO",
};

/** The active peak window as printed in tips. */
interface PeakText {
  /** "6:00 PM" */
  start: string;
  /** "10:00 PM" */
  end: string;
  /** "6:00 PM – 10:00 PM" */
  range: string;
}

/** How tips refer to one appliance. */
interface ApplianceRef {
  kind: AppliancePresetKey | "custom";
  /** Still carries a stock name for its kind, so the standard phrasing applies. */
  stock: boolean;
  /** Own display name without a " #N" instance marker; substituted when not stock. */
  name: string;
}

const formatHours = (h: number): string => h.toFixed(1);

/** Names often start a Roman Urdu sentence ("Bedroom heater ko …"), as createCustomAppliance also capitalises. */
const capitalizeFirst = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** Whitespace runs (newlines, tabs, padding) become one space, so a name can never break the one-tip-per-line messages. */
const cleanName = (name: string): string => name.replace(/\s+/g, " ").trim();

function describeAppliance(a: ApplianceConfig): ApplianceRef {
  const named = { id: a.id, name: cleanName(a.name) };
  const kind = applianceKindOf(named);
  const own = capitalizeFirst(stripInstanceNumber(named.name));
  if (kind === "custom") return { kind, stock: false, name: own || CUSTOM_FALLBACK_NAME };
  // A preset-kind appliance with a blank name is the stock appliance: standard phrasing, not its raw preset name.
  return { kind, stock: own === "" || isStockApplianceName(named), name: own || getPreset(kind).name };
}

function movedOutOfPeak(a: ApplianceConfig): boolean {
  return a.baselineWindow === "active_peak" && a.simulatedWindow !== "active_peak";
}

/** Hours/day cut from the baseline; cuts too small to print count as none. */
function hoursReducedBy(a: ApplianceConfig): number {
  const cut = a.baselineHoursPerDay - a.simulatedHoursPerDay;
  return cut >= MIN_CUT_HOURS ? cut : 0;
}

/** Tips worded for the appliance's kind. Empty when the kind has no tip for this change. */
function kindTips(a: ApplianceConfig, ref: ApplianceRef, outOfPeak: boolean, cut: number, peak: PeakText): PlanAction[] {
  const { stock, name } = ref;

  switch (ref.kind) {
    case "water_motor": {
      if (!outOfPeak) return [];
      const en = stock ? "the 1 HP water motor" : `the ${name}`;
      const ur = stock ? "Paani ki motor (1 HP)" : name;
      return [
        a.simulatedWindow === "solar_daytime"
          ? {
              en: `Run ${en} during solar hours (${SOLAR_HOURS}) instead of peak evening hours.`,
              ur: `${ur} dopahar solar time (${SOLAR_HOURS}) mein chalayen, shaam ke peak time mein nahi.`,
            }
          : {
              en: `Run ${en} after ${peak.end} or early morning instead of peak evening hours.`,
              ur: `${ur} ${peak.end} ke baad ya subah sawere chalayen, shaam ke peak time mein nahi.`,
            },
      ];
    }
    case "electric_iron":
      if (!outOfPeak) return [];
      return [
        stock
          ? {
              en: `Iron clothes outside the active peak window (${peak.range}).`,
              ur: `Kapron ki istri peak time (${peak.range}) se pehle ya baad mein karein.`,
            }
          : {
              en: `Iron clothes with the ${name} outside the active peak window (${peak.range}).`,
              ur: `${name} se kapron ki istri peak time (${peak.range}) se pehle ya baad mein karein.`,
            },
      ];
    case "washing_machine": {
      if (!outOfPeak) return [];
      const en = stock ? "washing machine" : name;
      const ur = stock ? "Washing machine" : name;
      return [
        {
          en: `Schedule ${en} cycles in morning solar hours or after ${peak.end}.`,
          ur: `${ur} subah ya dopahar solar time mein, ya ${peak.end} ke baad chalayen.`,
        },
      ];
    }
    case "electric_geyser": {
      if (!outOfPeak) return [];
      const en = stock ? "the geyser" : `the ${name}`;
      const ur = stock ? "Geyser" : name;
      return [
        {
          en: `Heat water with ${en} during solar hours (${SOLAR_HOURS}) or early morning instead of peak evening hours.`,
          ur: `${ur} se paani dopahar solar time (${SOLAR_HOURS}) mein ya subah sawere garam karein, shaam ke peak time mein nahi.`,
        },
      ];
    }
    case "microwave_oven": {
      if (!outOfPeak) return [];
      const en = stock ? "the microwave" : `the ${name}`;
      const ur = stock ? "Microwave" : name;
      return [
        {
          en: `Cook or reheat with ${en} before ${peak.start} or after ${peak.end}.`,
          ur: `${ur} mein khana ${peak.start} se pehle ya ${peak.end} ke baad pakayen ya garam karein.`,
        },
      ];
    }
    case "ac_inverter": {
      const tips: PlanAction[] = [];
      // The peak-window wording only fits an AC that ran in the peak; others get the generic cut tip.
      if (cut > 0 && a.baselineWindow === "active_peak") {
        tips.push({
          en: `Trim ${stock ? "1.5-ton AC" : name} runtime by ${formatHours(cut)} hr/day during the ${peak.start} – ${peak.end} peak window.`,
          ur: `${stock ? "AC (1.5 ton)" : name} ko peak time (${peak.start} – ${peak.end}) mein rozana ${formatHours(cut)} ghanta kam chalayen.`,
        });
      }
      if (outOfPeak) {
        tips.push({
          en: `Pre-cool rooms with the ${stock ? "AC" : name} before ${peak.start}, then switch to fans during the peak.`,
          ur: `${stock ? "AC" : name} se kamre ${peak.start} se pehle thanday kar lein, phir peak time mein pankhe chalayen.`,
        });
      }
      return tips;
    }
    default:
      // fan, fridge_freezer, deep_freezer and custom appliances use the generic phrasing.
      return [];
  }
}

/** Generic phrasing for any appliance: moved out of the peak, otherwise hours cut. */
function genericTips(a: ApplianceConfig, name: string, outOfPeak: boolean, cut: number): PlanAction[] {
  if (outOfPeak) {
    return [
      {
        en: `Move the ${name} out of the evening peak to ${WINDOW_EN[a.simulatedWindow]}.`,
        ur: `${name} ko shaam ke peak se hata kar ${WINDOW_UR[a.simulatedWindow]} mein chalayen.`,
      },
    ];
  }
  if (cut > 0) {
    return [
      {
        en: `Cut ${name} use by ${formatHours(cut)} hr/day.`,
        ur: `${name} rozana ${formatHours(cut)} ghanta kam chalayen.`,
      },
    ];
  }
  return [];
}

function applianceTips(a: ApplianceConfig, peak: PeakText): PlanAction[] {
  const ref = describeAppliance(a);
  const outOfPeak = movedOutOfPeak(a);
  const cut = hoursReducedBy(a);
  const specific = kindTips(a, ref, outOfPeak, cut, peak);
  return specific.length > 0 ? specific : genericTips(a, ref.name, outOfPeak, cut);
}

/**
 * Drops repeated tips, keeping the first occurrence. Letter case is ignored and either language
 * counts, so a stock geyser and a custom "Geyser" ("…the geyser…" / "…the Geyser…", same Roman
 * Urdu) give one tip.
 */
function uniqueActions(actions: readonly PlanAction[]): PlanAction[] {
  const seen = new Set<string>();
  return actions.filter((action) => {
    const keys = [`en:${action.en.toLowerCase()}`, `ur:${action.ur.toLowerCase()}`];
    if (keys.some((key) => seen.has(key))) return false;
    keys.forEach((key) => seen.add(key));
    return true;
  });
}

/** "Deep Freezer" → "deep freezer" for use mid-sentence; acronyms such as "AC" keep their capitals. */
function midSentence(label: string): string {
  return label
    .split(" ")
    .map((word) => (word.length > 1 && word === word.toUpperCase() ? word : word.toLowerCase()))
    .join(" ");
}

function heavyLoadLabel(a: ApplianceConfig): Bilingual {
  const ref = describeAppliance(a);
  if (ref.kind === "custom" || !ref.stock) {
    // Own name as typed (it sits mid-sentence), without a " #N" marker.
    const own = stripInstanceNumber(cleanName(a.name)) || ref.name;
    return { en: own, ur: own };
  }
  return { en: midSentence(getPreset(ref.kind).shortLabel), ur: SHORT_LABEL_UR[ref.kind] };
}

/**
 * Household appliances in use at ≥ 0.5 kW, heaviest first (max 4): those still in the peak, otherwise
 * the ones already moved out of it (keep them out). Null when the household has no heavy appliance.
 * An appliance is listed once, ignoring letter case and language ("washer" / "Washer", "istri" / "Istri").
 */
function heavyLoads(appliances: readonly ApplianceConfig[]): Bilingual | null {
  const heavy = appliances.filter((a) => a.simulatedHoursPerDay > 0 && a.currentKw >= HEAVY_LOAD_MIN_KW);
  const inPeak = heavy.filter((a) => a.simulatedWindow === "active_peak");
  // filter() returned new arrays, so sorting never reorders the caller's list.
  const candidates = (inPeak.length > 0 ? inPeak : heavy).sort((x, y) => y.currentKw - x.currentKw);

  const en: string[] = [];
  const ur: string[] = [];
  const seen = new Set<string>();
  for (const a of candidates) {
    const label = heavyLoadLabel(a);
    const keys = [label.en.toLowerCase(), label.ur.toLowerCase()];
    if (keys.some((key) => seen.has(key))) continue;
    keys.forEach((key) => seen.add(key));
    en.push(label.en);
    ur.push(label.ur);
    if (en.length >= HEAVY_LOAD_MAX_LISTED) break;
  }
  return en.length > 0 ? { en: en.join(", "), ur: ur.join(", ") } : null;
}

function generalActions(
  bill: BillData,
  appliances: readonly ApplianceConfig[],
  result: SimulationResult,
  peak: string,
): PlanAction[] {
  const hasSolar = bill.unitsExportedSolar > 0;
  // The stock examples only stand in when the list is empty; a household without heavy
  // appliances is never told about ones it removed.
  const heavy = heavyLoads(appliances) ?? (appliances.length === 0 ? FALLBACK_HEAVY_LOADS : null);
  const actions: PlanAction[] = [
    heavy
      ? {
          en: `Avoid running heavy loads (${heavy.en}) during ${peak}.`,
          ur: `Peak time (${peak}) mein bhaari cheezein (${heavy.ur}) na chalayen.`,
        }
      : {
          en: `Avoid running heavy loads during ${peak}.`,
          ur: `Peak time (${peak}) mein bhaari cheezein na chalayen.`,
        },
    hasSolar
      ? {
          en: `Fill the water tank and do laundry during solar hours (${SOLAR_HOURS}) when your panels are producing.`,
          ur: `Tanki bharna aur kapre dhona dopahar solar time (${SOLAR_HOURS}) mein karein jab panels bijli bana rahe hon.`,
        }
      : {
          en: "Fill the water tank and do laundry in the daytime or late night, not in the evening.",
          ur: "Tanki bharna aur kapre dhona din mein ya raat der se karein, shaam ko nahi.",
        },
  ];

  const { unitsOverSlab, slabLimit } = result.simulated;
  if (unitsOverSlab > 0 && unitsOverSlab <= 60) {
    actions.push({
      en: `Save about ${unitsOverSlab} more unit${unitsOverSlab === 1 ? "" : "s"} this month to drop below the ${slabLimit}-unit slab.`,
      ur: `Is mahine taqreeban ${unitsOverSlab} unit aur bachayen to bill ${slabLimit}-unit slab se neeche aa jayega.`,
    });
  }

  actions.push({
    en: "Switch off standby loads (TV, chargers, microwave) at the plug at night.",
    ur: "Raat ko TV, chargers aur microwave ka plug band kar dein (standby bijli bhi khaata hai).",
  });
  return actions;
}

export function generateActionPlan(
  bill: BillData,
  appliances: readonly ApplianceConfig[],
  result: SimulationResult,
  batteryAllocation: number,
): ActionPlan {
  const peakStart = formatTime12h(result.activePeakWindow.start);
  const peakEnd = formatTime12h(result.activePeakWindow.end);
  const peak = `${peakStart} – ${peakEnd}`;
  const peakText: PeakText = { start: peakStart, end: peakEnd, range: peak };

  // Appliance tips in household order, identical ones merged.
  const actions = uniqueActions(appliances.flatMap((a) => applianceTips(a, peakText)));

  if (bill.batteryCapacityKwh > 0 && batteryAllocation >= BATTERY_TIP_MIN_ALLOCATION) {
    // Keep a slot for the battery tip even when many appliances changed.
    actions.splice(MAX_TIPS - 1);
    actions.push({
      en: `Reserve the ${bill.batteryCapacityKwh} kWh battery to power essential evening loads during ${peakStart} – ${peakEnd}.`,
      ur: `${bill.batteryCapacityKwh} kWh battery ko shaam ${peakStart} – ${peakEnd} ke zaroori kaamon (pankhe, lights, fridge) ke liye bacha kar rakhein.`,
    });
  }

  for (const extra of generalActions(bill, appliances, result, peak)) {
    if (actions.length >= MIN_TIPS) break;
    actions.push(extra);
  }

  const routine = actions.slice(0, MAX_TIPS);
  const { conservative, optimistic, likely } = result.monthlyEnergySavingsRange;
  const range = `${formatPkr(conservative)} – ${formatPkr(optimistic)}`;
  const provider = PROVIDER_NAME[bill.provider];

  const romanUrduMessage = [
    "*⚡ Bijli Bachat Plan: Ghar ke liye*",
    "",
    "Assalam-o-Alaikum sab ko!",
    `Hamare ${provider} bill mein shaam ka *peak time ${peak}* hai. Is waqt bijli sab se mehngi hoti hai, is liye mil kar yeh routine follow karein:`,
    "",
    "*Rozana ka routine:*",
    ...routine.map((a) => `• ${a.ur}`),
    "",
    likely > 0
      ? `Andaza: is routine se har mahine taqreeban *${range}* energy charges mein bachat ho sakti hai.`
      : "Abhi simulator mein bachat zero hai. Upar wale steps follow karein, phir agle bill mein farq dekhein.",
    "",
    "Shukriya! 🙏",
    "",
    "_Note: Yeh estimated energy savings hain; final bill taxes, FPA/QTA adjustments aur actual usage par depend karta hai._",
  ].join("\n");

  const englishMessage = [
    "*⚡ Bijli Bachat Plan: Our Household Routine*",
    "",
    `Our ${provider} *peak window is ${peak}*, when electricity costs the most. Let's follow this routine:`,
    "",
    "*Daily routine:*",
    ...routine.map((a) => `• ${a.en}`),
    "",
    likely > 0
      ? `Estimated savings: *${range} per month* in energy charges.`
      : "The simulator shows no savings yet. Try these steps and compare next month's bill.",
    "",
    "_Note: These are estimated energy savings; the final bill depends on taxes, FPA/QTA adjustments and actual usage._",
  ].join("\n");

  return {
    tips: routine.map((a) => a.en),
    romanUrduMessage,
    englishMessage,
  };
}
