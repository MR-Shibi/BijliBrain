/**
 * Usage Intake Bot engine: a deterministic, rule-based chat parser that turns short
 * English / Roman Urdu replies ("2 ACs", "motor solar", "geyser nahi hai", "battery 90%")
 * into appliance-list, battery-allocation and bill changes, plus the bot's next message.
 *
 * Pure module: no React, no I/O, no Date / Math.random. Inputs are never mutated;
 * every change returns new arrays / objects.
 */

import {
  CUSTOM_DEFAULT_HOURS,
  CUSTOM_DEFAULT_KW,
  CUSTOM_DEFAULT_WINDOW,
  MAX_HOURS_PER_DAY,
  applianceKindOf,
  applianceShortLabel,
  cloneAppliance,
  containsPhrase,
  createApplianceFromPreset,
  createCustomAppliance,
  findPresetInText,
  getPreset,
  normalizeForMatch,
  stripInstanceNumber,
} from "@/data/appliancePresets";
import { formatDecimal, formatPkr, formatTime12h, formatUnits } from "@/lib/format";
import { nextIntakeStep } from "@/lib/intakeSteps";
import { DEFAULT_BATTERY_PEAK_ALLOCATION_PERCENT, resolvePeakWindow } from "@/lib/tariffEngine";
import type {
  ApplianceConfig,
  AppliancePreset,
  AppliancePresetKey,
  BillData,
  BillIntakeMessage,
  IntakeBotState,
  IntakeQuickReply,
  IntakeStep,
  UsageWindow,
} from "@/types/bijli";

/* ------------------------------------------------------------------ */
/* Public API types                                                    */
/* ------------------------------------------------------------------ */

export interface ProcessIntakeParams {
  state: IntakeBotState;
  userText: string;
  bill: BillData;
  appliances: ApplianceConfig[];
  batteryAllocation: number;
}

export interface ProcessIntakeResult {
  nextState: IntakeBotState;
  nextAppliances: ApplianceConfig[];
  nextBatteryAllocation: number;
  nextBillPatch?: Partial<BillData>;
}

/* ------------------------------------------------------------------ */
/* Constants & vocabulary (all phrases in normalizeForMatch form)      */
/* ------------------------------------------------------------------ */

const MAX_INPUT_CHARS = 500;
const MAX_QUICK_REPLIES = 6;
const MAX_COUNT = 20;
/** Sanity caps so typos ("99999 kw") or 400-digit numbers can't produce absurd or non-finite bills. */
const MAX_APPLIANCE_KW = 50;
const MAX_BATTERY_KWH = 100;
const MAX_EXPORT_UNITS = 100_000;
const NEGATIVE_NOTE = "Negative numbers don't work here, so I ignored that value.";
const SOLAR_START_HOUR = 10;
const SOLAR_END_HOUR = 16;
const KW_PER_AC_TON = 0.93;
const KW_PER_HP = 0.746;
const KW_ASK_VALUES: readonly string[] = ["0.1 kw", "0.5 kw", "1 kw", "2 kw"];

const WINDOW_LABEL: Record<UsageWindow, string> = {
  solar_daytime: "Solar Hours",
  off_peak: "Off-Peak",
  active_peak: "Peak",
};

const NUMBER_WORDS: Readonly<Record<string, number>> = {
  zero: 0,
  sifar: 0,
  one: 1,
  ek: 1,
  aik: 1,
  two: 2,
  do: 2,
  three: 3,
  teen: 3,
  four: 4,
  char: 4,
  chaar: 4,
  five: 5,
  paanch: 5,
  panch: 5,
  six: 6,
  chhe: 6,
  chay: 6,
  seven: 7,
  saat: 7,
  eight: 8,
  aath: 8,
  nine: 9,
  nau: 9,
  ten: 10,
  das: 10,
};
const HOUR_WORDS: Readonly<Record<string, number>> = { ...NUMBER_WORDS, dedh: 1.5, dhai: 2.5, dhaai: 2.5 };
const NUMBER_WORD_SET = new Set(Object.keys(HOUR_WORDS));
const NUM_WORDS_RE = Object.keys(NUMBER_WORDS).join("|");
const HOUR_WORDS_RE = Object.keys(HOUR_WORDS).join("|");
const DECIMAL_RE = "\\d+(?:\\.\\d+)?";

const REMOVE_EXPLICIT: readonly string[] = [
  "remove",
  "delete",
  "drop",
  "without",
  "hatao",
  "hata do",
  "hatado",
  "hata dein",
  "hata den",
  "nikalo",
  "nikal do",
  "nikaldo",
];
const REMOVE_NEGATION: readonly string[] = [
  "no",
  "don t have",
  "dont have",
  "do not have",
  "nahi hai",
  "nahin hai",
  "nahi",
  "nahin",
  "not",
];
const ADD_PHRASES: readonly string[] = [
  "add",
  "include",
  "install",
  "plus",
  "lagao",
  "laga do",
  "lagado",
  "dalo",
  "daalo",
  "daal do",
  "dal do",
  "shamil karo",
];
/** "X bhi hai" = "there's also X": adds X only if it's missing (never a duplicate), or updates it. */
const ALSO_PHRASES: readonly string[] = ["bhi hai", "bhi hain", "bhi"];
const ANOTHER_PHRASES: readonly string[] = ["another", "more"];
/** "more"/"extra" only means another unit right before an appliance ("2 more ACs"), not in "AC 2 more hours". */
const ANOTHER_BEFORE_MENTION_RE = / (?:more|extra) zzapp\d+ /;
/** English words around "do" that make it the verb, not Roman Urdu "two" ("how do ACs work"). */
const DO_VERB_BEFORE = new Set([
  ...["how", "what", "why", "where", "when", "which", "who", "i", "you", "u", "we", "they", "to", "please", "pls"],
  ...["should", "can", "could", "would", "will", "shall", "must", "might", "may", "does", "did", "not", "don", "t"],
]);
const DO_VERB_AFTER = new Set([
  ...["use", "uses", "consume", "consumes", "work", "works", "run", "runs", "need", "needs", "cost", "costs", "affect"],
  ...["affects", "have", "make", "take", "matter", "really", "actually", "save", "help", "draw", "eat", "waste", "add"],
]);
/** A trailing "next" without a separator ("add fridge next") still advances the step. */
const TRAILING_NEXT_RE = / next(?: step)?(?: please| pls)? $/;
/** At the battery step a bare "5 kWh" or "90%" can only be about the battery. */
const BATTERY_STEP_VALUE_RE = / \d+(?:\.\d+)? ?(?:kwh|%|percent) /;
/** Unit words after "+N": "+2 hours" is a value, not "add 2". */
const UNIT_WORDS = new Set([
  ...["h", "hr", "hrs", "hour", "hours", "ghanta", "ghante", "ghantay", "ghantey", "ghanton", "min", "mins", "minute"],
  ...["minutes", "kw", "kwh", "kilowatt", "kilowatts", "w", "watt", "watts", "hp", "ton", "tons", "tonne", "tonnes"],
  ...["unit", "units", "percent", "pct", "baje", "bajay", "bajey", "bje", "am", "pm", "x"],
]);
/** "din mein 5 ghante" = 5 hours a day; only without an hours value does "din mein" mean daytime. */
const PER_DAY_PHRASES: readonly string[] = ["din mein", "din main", "din me"];
const HABIT_PHRASES: readonly string[] = [
  "usually",
  "normally",
  "currently",
  "right now",
  "abhi",
  "aam taur",
  "aam tor",
  "already",
];
const NAV_PHRASES: readonly string[] = [
  "theek hai",
  "thik hai",
  "sahi hai",
  "looks right",
  "looks good",
  "go ahead",
  "move on",
  "next",
  "done",
  "skip",
  "continue",
  "aage",
  "agay",
  "agla",
  "ok",
  "okay",
  "theek",
  "thik",
  "correct",
  "yes",
  "haan",
  "han",
  "ji",
  "yeah",
  "yep",
];
const NAV_FILLERS = new Set(["that", "s", "is", "it", "all", "this", "please", "pls", "chalo", "bas", "step", "lets", "let", "us", "go", "sab", "hai", "fine", "good", "great", "right"]);
const SUMMARY_WORDS: readonly string[] = ["summary", "list", "status", "show", "dikhao"];
const HELP_WORDS: readonly string[] = ["help", "madad"];
const RESTART_PHRASES: readonly string[] = ["restart", "start over", "shuru se"];
const BATTERY_WORDS: readonly string[] = ["battery", "batteries", "batt", "betri", "batri", "ups", "lithium"];
const NEGATION_WORDS: readonly string[] = ["no", "nahi", "nahin", "don t have", "dont have", "do not have", "without", "none"];
const FULL_WORDS: readonly string[] = ["full", "max", "maximum", "poori", "puri"];
const HALF_WORDS: readonly string[] = ["half", "aadhi", "adhi"];
const EXPORT_WORDS: readonly string[] = ["export", "exported", "exports", "exporting"];
const MORNING_WORDS: readonly string[] = ["subah", "morning", "fajr"];
const PM_WORDS: readonly string[] = ["dopahar", "dupahar", "afternoon", "shaam", "sham", "evening", "maghrib"];
const NIGHT_WORDS: readonly string[] = ["raat", "night"];
/** Hour units shared by the absolute and relative hour patterns. */
const HOUR_UNITS_RE = "h|hr|hrs|hour|hours|ghanta|ghante|ghantay|ghantey|ghanton";
/** "2 more hours" / "2 hours more" / "1 ghanta zyada" (+) and "1 hour less" / "1 ghanta kam" (−). */
const UP_WORDS_RE = "more|extra|zyada|ziada|ziyada";
const DOWN_WORDS_RE = "less|fewer|kam|kum";
/** Direction words for "reduce AC by 1 hour" / "increase AC by 1 hour". */
const DOWN_VERBS: readonly string[] = ["reduce", "cut", "decrease", "lower", "trim", "drop", "less", "fewer", "kam", "kum"];
const UP_VERBS: readonly string[] = ["increase", "raise", "extend", "more", "extra", "zyada", "ziada", "ziyada"];
/** Words allowed around bare appliance mentions when values are shared back ("both the motor and iron solar"). */
const CARRY_FILLERS: readonly string[] = ["the", "my", "our", "both", "dono"];
/** Multi-word verbs stripped before count detection, so "hata do geyser" is not "2 geysers". */
const MULTI_WORD_VERBS: readonly string[] = [
  "hata do",
  "hata dein",
  "hata den",
  "nikal do",
  "laga do",
  "daal do",
  "dal do",
  "shamil karo",
  "bhi hai",
  "nahi hai",
  "nahin hai",
  "don t have",
  "dont have",
  "do not have",
];

const WINDOW_PHRASE_TABLE: readonly { phrase: string; window: UsageWindow }[] = [
  { phrase: "solar hours", window: "solar_daytime" },
  { phrase: "during the day", window: "solar_daytime" },
  { phrase: "din mein", window: "solar_daytime" },
  { phrase: "din main", window: "solar_daytime" },
  { phrase: "din me", window: "solar_daytime" },
  { phrase: "din ko", window: "solar_daytime" },
  { phrase: "daytime", window: "solar_daytime" },
  { phrase: "solar", window: "solar_daytime" },
  { phrase: "dopahar", window: "solar_daytime" },
  { phrase: "dupahar", window: "solar_daytime" },
  { phrase: "afternoon", window: "solar_daytime" },
  { phrase: "noon", window: "solar_daytime" },
  { phrase: "dhoop", window: "solar_daytime" },
  { phrase: "active peak", window: "active_peak" },
  { phrase: "peak", window: "active_peak" },
  { phrase: "evening", window: "active_peak" },
  { phrase: "shaam", window: "active_peak" },
  { phrase: "sham", window: "active_peak" },
  { phrase: "maghrib", window: "active_peak" },
  { phrase: "offpeak", window: "off_peak" },
  { phrase: "non peak", window: "off_peak" },
  { phrase: "nonpeak", window: "off_peak" },
  { phrase: "late night", window: "off_peak" },
  { phrase: "night", window: "off_peak" },
  { phrase: "raat", window: "off_peak" },
  { phrase: "morning", window: "off_peak" },
  { phrase: "subah", window: "off_peak" },
  { phrase: "fajr", window: "off_peak" },
];
const WINDOW_PHRASES = [...WINDOW_PHRASE_TABLE].sort((a, b) => b.phrase.length - a.phrase.length);

/** Words dropped when deriving a custom appliance's name from a clause. */
const NAME_STOP_WORDS = new Set([
  ...WINDOW_PHRASES.flatMap((w) => w.phrase.split(" ")),
  ...HABIT_PHRASES.flatMap((p) => p.split(" ")),
  ...["add", "include", "install", "plus", "lagao", "lagado", "laga", "dalo", "daalo", "daal", "dal", "shamil", "karo"],
  ...["kar", "bhi", "hai", "hain", "another", "more", "custom", "appliance", "called", "named", "name", "a", "an"],
  ...["the", "my", "our", "ka", "ki", "ke", "ko", "new", "also", "please", "pls", "i", "we", "have", "has", "got"],
  ...["with", "of", "for", "at", "in", "on", "to", "from", "per", "day", "daily", "rozana", "roz", "am", "pm"],
  ...["baje", "bajay", "h", "hr", "hrs", "hour", "hours", "ghanta", "ghante", "ghantay", "kw", "w", "watt", "watts"],
  ...["x", "and", "aur", "it", "is", "uses", "use", "runs", "run", "chalta", "chalti", "time", "hai"],
]);

/* ------------------------------------------------------------------ */
/* Small helpers                                                       */
/* ------------------------------------------------------------------ */

const round2 = (n: number): number => Math.round(n * 100) / 100;
const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));
const hasAny = (text: string, phrases: readonly string[]): boolean => phrases.some((p) => containsPhrase(text, p));
const pad = (text: string): string => ` ${text.replace(/\s+/g, " ").trim()} `;
const isBlank = (text: string): boolean => text.trim() === "";

function numberFrom(token: string): number {
  if (/^\d/.test(token)) return Number(token);
  return HOUR_WORDS[token] ?? Number.NaN;
}

function stripPhrases(text: string, phrases: readonly string[]): string {
  let out = text;
  for (const p of phrases) {
    while (out.includes(` ${p} `)) out = out.replace(` ${p} `, " ");
  }
  return pad(out);
}

/** "2026-11" → "Nov 2026"; anything else is returned as typed. */
function formatBillingMonth(billingMonth: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(billingMonth.trim());
  if (!match) return billingMonth;
  const names = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const month = Number(match[2]);
  return month >= 1 && month <= 12 ? `${names[month - 1]} ${match[1]}` : billingMonth;
}

function providerLabel(bill: BillData): string {
  return bill.provider === "K-Electric" ? "K-Electric" : "WAPDA / DISCO";
}

function hhmmToHours(hhmm: string): number {
  const [h, m = "0"] = hhmm.split(":");
  const hours = Number(h) + Number(m) / 60;
  return Number.isFinite(hours) ? hours : 0;
}

/** Window an hour of the day (0–24, fractional) falls into for this bill. */
function classifyHour(hour: number, bill: BillData): UsageWindow {
  const peak = resolvePeakWindow(bill);
  const start = hhmmToHours(peak.start);
  const end = hhmmToHours(peak.end);
  const inPeak = start <= end ? hour >= start && hour < end : hour >= start || hour < end;
  if (inPeak) return "active_peak";
  if (hour >= SOLAR_START_HOUR && hour < SOLAR_END_HOUR) return "solar_daytime";
  return "off_peak";
}

type DayPart = "morning" | "pm" | "night";

function dayPartOf(text: string): DayPart | undefined {
  if (hasAny(text, MORNING_WORDS)) return "morning";
  if (hasAny(text, PM_WORDS)) return "pm";
  if (hasAny(text, NIGHT_WORDS)) return "night";
  return undefined;
}

/** Clock reading → hour of day, using am/pm, day-part words, or Pakistani defaults. */
function resolveClock(hour: number, minute: number, meridiem: string | undefined, dayPart: DayPart | undefined): number | null {
  if (!Number.isFinite(hour) || !Number.isFinite(minute) || hour > 24 || minute > 59) return null;
  const m = minute / 60;
  if (meridiem === "am" || meridiem === "pm") {
    if (hour < 1 || hour > 12) return null;
    return (hour % 12) + (meridiem === "pm" ? 12 : 0) + m;
  }
  if (hour === 0 || hour >= 13) return (hour % 24) + m;
  if (dayPart === "morning") return (hour % 12) + m;
  if (dayPart === "pm") return (hour % 12) + 12 + m;
  if (dayPart === "night") {
    if (hour >= 6 && hour <= 11) return hour + 12 + m;
    return (hour % 12) + m;
  }
  if (hour >= 1 && hour <= 6) return hour + 12 + m;
  if (hour >= 7 && hour <= 11) return hour + m;
  return 12 + m;
}

/* ------------------------------------------------------------------ */
/* Clause parsing                                                      */
/* ------------------------------------------------------------------ */

/** Split a message into normalized clauses; "ek aur X" / "one more X" become "another X" first. */
interface SplitClause {
  text: string;
  /** Joined to the next clause by "and" / "aur" / "&" (a list), not by a comma or "then". */
  andNext: boolean;
}

function splitIntoClauses(raw: string): SplitClause[] {
  const prepared = raw
    .slice(0, MAX_INPUT_CHARS)
    // "1,500 w" is one number, not two clauses.
    .replace(/\d{1,3}(?:,\d{3})+(?!\d)/g, (m: string) => m.replace(/,/g, ""))
    // normalizeForMatch drops "+" and "-": keep their meaning as words. "+1 fan" / "+2 ACs" add units
    // ("+2 hours" keeps the old reading, 2 hours); "-10%" / "AC -2 hours" (ASCII hyphen or the U+2212
    // minus sign) are negative and get ignored.
    .replace(/(^|[\s(:=])\+(\d+)(\s+)([a-zA-Z]+)/g, (_m: string, pre: string, n: string, sp: string, word: string) =>
      UNIT_WORDS.has(word.toLowerCase()) ? `${pre}${n}${sp}${word}` : `${pre}plus ${n}${sp}${word}`,
    )
    .replace(/(^|[\s(:=])[-−](?=\d)/g, "$1minus ")
    .replace(/×/g, " x")
    .replace(/(\d{1,2}):(\d{2})/g, " clk$1x$2 ")
    .replace(/&/g, " and ");
  const clauses: SplitClause[] = [];
  for (const piece of prepared.split(/[,;\n\r]+/)) {
    const normalized = normalizeForMatch(piece).replace(/ (?:ek|aik) aur /g, " another ").replace(/ one more /g, " another ");
    // The capture group keeps each separator, so list joins ("and"/"aur") can be told apart from "then".
    const parts = normalized.split(/ (and|then|phir|aur) /);
    for (let k = 0; k < parts.length; k += 2) {
      const text = normalizeForMatch(parts[k]);
      if (isBlank(text)) continue;
      const separator = parts[k + 1];
      clauses.push({ text, andNext: separator === "and" || separator === "aur" });
    }
  }
  return clauses;
}

/**
 * Values that end a list apply to every appliance in it: "motor and iron solar",
 * "motor, iron and washer off-peak", "AC aur geyser 2 ghante". Only a run of bare appliance
 * mentions that ends in "and"/"aur" right before the clause with the values receives them, so a
 * comma-only answer like "AC, fridge, fan 10 hours" keeps meaning the fan alone.
 */
function shareListValues(clauses: readonly SplitClause[], list: readonly ApplianceConfig[], bill: BillData): string[] {
  const texts = clauses.map((c) => c.text);
  const isBare = (text: string): boolean => {
    const found = findMentions(text, list);
    if (found.mentions.length === 0) return false;
    return isBlank(stripPhrases(found.text.replace(/ zzapp\d+(?= )/g, " "), CARRY_FILLERS));
  };
  const valuesOf = (text: string): string | null => {
    const found = findMentions(text, list);
    if (found.mentions.length === 0) return null;
    if ([ADD_PHRASES, REMOVE_EXPLICIT, ALSO_PHRASES, BATTERY_WORDS].some((p) => hasAny(found.text, p))) return null;
    if (containsPhrase(found.text, "custom")) return null;
    const { fields } = extractFields(found.text, bill);
    if (!hasApplianceFields(fields) || fields.negative) return null;
    const values = countsFor(found.text, found.mentions).rest.replace(/ zzapp\d+(?= )/g, " ");
    return isBlank(values) ? null : values;
  };
  for (let j = texts.length - 1; j > 0; j -= 1) {
    if (!clauses[j - 1].andNext) continue;
    const values = valuesOf(texts[j]);
    if (values === null) continue;
    for (let i = j - 1; i >= 0 && isBare(texts[i]); i -= 1) texts[i] = pad(`${texts[i]} ${values}`);
  }
  return texts;
}

interface ClauseFields {
  hours?: number;
  /** Relative change to the current hours: "+2" for "2 more hours", "−1" for "1 ghanta kam". */
  hoursDelta?: number;
  kw?: number;
  kwh?: number;
  tons?: number;
  percent?: number;
  window?: UsageWindow;
  /** The clause had a negative number ("-10%", "AC -2 hours"); that value was ignored. */
  negative?: boolean;
}

/** Picks the destination window: ignores "from peak" / "peak se", prefers the one after " to ". */
function detectWindow(text: string): UsageWindow | undefined {
  const taken: { start: number; end: number }[] = [];
  const hits: { index: number; window: UsageWindow; source: boolean }[] = [];
  for (const { phrase, window } of WINDOW_PHRASES) {
    for (const form of [phrase, `${phrase}s`]) {
      let from = 0;
      for (;;) {
        const idx = text.indexOf(` ${form} `, from);
        if (idx === -1) break;
        const start = idx + 1;
        const end = start + form.length;
        if (!taken.some((t) => start < t.end && t.start < end)) {
          taken.push({ start, end });
          const before = text.slice(0, start);
          const source =
            before.endsWith(" from ") || before.endsWith(" instead of ") || text.startsWith(" se ", end);
          hits.push({ index: start, window, source });
        }
        from = start;
      }
    }
  }
  if (hits.length === 0) return undefined;
  hits.sort((a, b) => a.index - b.index);
  const targets = hits.filter((h) => !h.source);
  if (targets.length === 0) return hits.some((h) => h.window === "active_peak") ? "off_peak" : undefined;
  const toIndex = text.lastIndexOf(" to ");
  const afterTo = toIndex === -1 ? undefined : targets.find((h) => h.index > toIndex);
  return (afterTo ?? targets[0]).window;
}

const AVOID_PEAK_RE =
  / (?:not in|not during|out of|outside of|outside|avoid|away from|after) (?:the )?(?:active )?peak(?= )| (?:active )?peak (?:se bahar|ke bahar|ke baad|(?:(?:mein|me|main|mai|pe|par|time|waqt|hours) )?(?:nahi|nahin|na|mat))(?= )/g;
/** "minus 10%", "minus 2 hours" (from "-10%", "-2 hours"): dropped, and the clause is flagged. */
const NEGATIVE_VALUE_RE = new RegExp(
  ` minus ${DECIMAL_RE}(?: ?(?:%|percent|pct|kwh|kw|kilowatts?|w|watts?|hp|tons?|tonnes?|mins?|minutes?|h|hrs?|hours?|ghant(?:a|e|ay|ey)|ghanton|units?))?(?= )`,
  "g",
);

/** Pulls times, %, kWh, kW, W, HP, tons, minutes, hours and windows out of a clause. */
function extractFields(input: string, bill: BillData): { rest: string; fields: ClauseFields } {
  const fields: ClauseFields = {};
  const dayPart = dayPartOf(input);
  let timeHour: number | undefined;
  let minutes: number | undefined;
  let avoidPeak = false;
  const setTime = (hour: number | null): void => {
    if (hour !== null && timeHour === undefined) timeHour = hour;
  };
  // First value wins; non-finite values (400-digit numbers) are ignored.
  const first = (current: number | undefined, value: number): number | undefined =>
    current !== undefined ? current : Number.isFinite(value) ? value : undefined;

  let rest = input
    .replace(NEGATIVE_VALUE_RE, () => {
      fields.negative = true;
      return " ";
    })
    .replace(/ (?:at )?clk(\d{1,2})x(\d{2})(?: (am|pm))?(?= )/g, (_m: string, h: string, mm: string, mer?: string) => {
      setTime(resolveClock(Number(h), Number(mm), mer, dayPart));
      return " ";
    })
    .replace(/ (?:at )?(\d{1,2})(?:\.(\d{1,2}))? ?(am|pm)(?= )/g, (_m: string, h: string, mm: string | undefined, mer: string) => {
      setTime(resolveClock(Number(h), Number(mm ?? "0"), mer, dayPart));
      return " ";
    })
    .replace(new RegExp(` (?:at )?(\\d{1,2}|${NUM_WORDS_RE}) (?:baje|bajay|bajey|bje)(?= )`, "g"), (_m: string, h: string) => {
      setTime(resolveClock(numberFrom(h), 0, undefined, dayPart));
      return " ";
    })
    .replace(new RegExp(` (${DECIMAL_RE}) ?(?:%|percent|pct|fisad|feesad)(?= )`, "g"), (_m: string, n: string) => {
      fields.percent = first(fields.percent, Number(n));
      return " ";
    })
    .replace(new RegExp(` (${DECIMAL_RE}) ?kwh(?= )`, "g"), (_m: string, n: string) => {
      fields.kwh = first(fields.kwh, Number(n));
      return " ";
    })
    .replace(new RegExp(` (${DECIMAL_RE}) ?(?:kw|kilowatt|kilowatts)(?= )`, "g"), (_m: string, n: string) => {
      fields.kw = first(fields.kw, Number(n));
      return " ";
    })
    .replace(new RegExp(` (${DECIMAL_RE}) ?(?:w|watt|watts)(?= )`, "g"), (_m: string, n: string) => {
      fields.kw = first(fields.kw, round2(Number(n) / 1000));
      return " ";
    })
    .replace(new RegExp(` (${DECIMAL_RE}) ?hp(?= )`, "g"), (_m: string, n: string) => {
      fields.kw = first(fields.kw, round2(Number(n) * KW_PER_HP));
      return " ";
    })
    .replace(new RegExp(` (${DECIMAL_RE}) ?(?:ton|tons|tonne|tonnes)(?= )`, "g"), (_m: string, n: string) => {
      fields.tons = first(fields.tons, Number(n));
      return " ";
    })
    .replace(new RegExp(` (${DECIMAL_RE}) ?(?:min|mins|minute|minutes)(?= )`, "g"), (_m: string, n: string) => {
      minutes = first(minutes, Number(n));
      return " ";
    })
    // Relative hours first, so "2 more hours" / "1 ghanta kam" are not read as absolute values.
    .replace(
      new RegExp(
        ` (${DECIMAL_RE}|${HOUR_WORDS_RE}) (?:(${UP_WORDS_RE}) )?(?:${HOUR_UNITS_RE})(?: (${UP_WORDS_RE}|${DOWN_WORDS_RE}))?(?= )`,
        "g",
      ),
      (m: string, n: string, upBefore: string | undefined, after: string | undefined) => {
        if (!upBefore && !after) return m;
        const sign = after !== undefined && new RegExp(`^(?:${DOWN_WORDS_RE})$`).test(after) ? -1 : 1;
        fields.hoursDelta = first(fields.hoursDelta, sign * numberFrom(n));
        return " ";
      },
    )
    // "reduce AC by 1 hour" / "increase AC by 2 hours": the direction comes from the verb.
    .replace(new RegExp(` by (${DECIMAL_RE}|${HOUR_WORDS_RE}) ?(?:${HOUR_UNITS_RE})(?= )`, "g"), (m: string, n: string) => {
      const down = hasAny(input, DOWN_VERBS);
      const up = hasAny(input, UP_VERBS);
      if (down === up) return m;
      fields.hoursDelta = first(fields.hoursDelta, (down ? -1 : 1) * numberFrom(n));
      return " ";
    })
    .replace(/ (?:half an hour|half hour|half hr|aadha ghanta|adha ghanta|aadhe ghante|aadha ghante)(?= )/g, () => {
      fields.hours = first(fields.hours, 0.5);
      return " ";
    })
    .replace(
      new RegExp(` (${DECIMAL_RE}|${HOUR_WORDS_RE}) ?(?:h|hr|hrs|hour|hours|ghanta|ghante|ghantay|ghantey|ghanton)(?= )`, "g"),
      (_m: string, n: string) => {
        fields.hours = first(fields.hours, numberFrom(n));
        return " ";
      },
    )
    .replace(AVOID_PEAK_RE, () => {
      avoidPeak = true;
      return " ";
    });

  if (minutes !== undefined) fields.hours = round2((fields.hours ?? 0) + minutes / 60);
  if (fields.hours !== undefined) fields.hours = round2(clamp(fields.hours, 0, MAX_HOURS_PER_DAY));
  if (fields.hoursDelta !== undefined) {
    fields.hoursDelta = round2(clamp(fields.hoursDelta, -MAX_HOURS_PER_DAY, MAX_HOURS_PER_DAY));
  }
  const hasHours = fields.hours !== undefined || fields.hoursDelta !== undefined;
  if (avoidPeak) fields.window = "off_peak";
  else fields.window = detectWindow(hasHours ? stripPhrases(rest, PER_DAY_PHRASES) : rest);
  if (timeHour !== undefined) fields.window = classifyHour(timeHour, bill);
  rest = pad(rest);
  return { rest, fields };
}

/** kW implied by the clause: explicit kW / W / HP, else AC tonnage. */
function fieldKw(fields: ClauseFields): number | undefined {
  if (fields.kw !== undefined && fields.kw > 0) return round2(Math.min(fields.kw, MAX_APPLIANCE_KW));
  if (fields.tons !== undefined && fields.tons > 0) return round2(Math.min(fields.tons * KW_PER_AC_TON, MAX_APPLIANCE_KW));
  return undefined;
}

function hasApplianceFields(fields: ClauseFields): boolean {
  return (
    fields.hours !== undefined ||
    fields.hoursDelta !== undefined ||
    fieldKw(fields) !== undefined ||
    fields.window !== undefined
  );
}

/** Only a relative hours change ("AC 1 hour less"), nothing absolute. */
function onlyRelativeHours(fields: ClauseFields): boolean {
  return (
    fields.hoursDelta !== undefined && fields.hours === undefined && fieldKw(fields) === undefined && fields.window === undefined
  );
}

/* ------------------------------------------------------------------ */
/* Appliance mentions                                                  */
/* ------------------------------------------------------------------ */

interface Mention {
  token: string;
  kind: AppliancePresetKey | "custom";
  preset?: AppliancePreset;
  /** Set when the clause named a specific existing appliance ("Heater", "Bedroom AC"). */
  nameKey?: string;
  label: string;
}

const nameKeyOf = (a: Pick<ApplianceConfig, "name">): string => normalizeForMatch(stripInstanceNumber(a.name)).trim();

function replaceForm(text: string, phrase: string, token: string): string | null {
  for (const form of [phrase, `${phrase}s`, `${phrase}es`]) {
    if (text.includes(` ${form} `)) return text.replace(` ${form} `, ` ${token} `);
  }
  return null;
}

/** Existing appliance names first (longest wins), then preset keywords; each becomes a "zzappN" token. */
function findMentions(clause: string, list: readonly ApplianceConfig[]): { text: string; mentions: Mention[] } {
  let text = clause;
  const mentions: Mention[] = [];
  // Two-letter custom names ("TV", "PC") count too, unless they are a preset keyword ("ac") or a common word.
  const usableName = (n: string): boolean =>
    n.length >= 3 || (n.length === 2 && !findPresetInText(n) && !NUMBER_WORD_SET.has(n) && !NAME_STOP_WORDS.has(n));
  const names = [...new Set(list.map(nameKeyOf))].filter(usableName).sort((a, b) => b.length - a.length);
  // Every replaced phrase gets its own token, even a repeat that adds no new mention ("fan fan ac"),
  // so a later mention never shares a token (and a count) with an earlier phrase.
  let tokenCount = 0;
  for (const name of names) {
    const token = `zzapp${tokenCount}`;
    const replaced = replaceForm(text, name, token);
    const target = list.find((a) => nameKeyOf(a) === name);
    if (replaced === null || !target) continue;
    tokenCount += 1;
    text = replaced;
    mentions.push({ token, kind: applianceKindOf(target), nameKey: name, label: stripInstanceNumber(target.name) });
  }
  for (let guard = 0; guard < 6; guard += 1) {
    const hit = findPresetInText(text);
    if (!hit) break;
    const token = `zzapp${tokenCount}`;
    const replaced = replaceForm(text, hit.keyword, token);
    if (replaced === null) break;
    tokenCount += 1;
    text = replaced;
    if (!mentions.some((m) => !m.nameKey && m.kind === hit.preset.key)) {
      mentions.push({ token, kind: hit.preset.key, preset: hit.preset, label: hit.preset.shortLabel });
    }
  }
  return { text, mentions };
}

function targetsOf(mention: Mention, list: readonly ApplianceConfig[]): ApplianceConfig[] {
  return mention.nameKey
    ? list.filter((a) => nameKeyOf(a) === mention.nameKey)
    : list.filter((a) => applianceKindOf(a) === mention.kind);
}

/** "2 zzapp0" / "do zzapp0" / "2x zzapp0" / "zzapp0 x2" → counts per mention; returns text without the count numbers. */
function countsFor(text: string, mentions: readonly Mention[]): { counts: Map<string, number>; rest: string } {
  const counts = new Map<string, number>();
  let rest = text;
  for (const m of mentions) {
    rest = rest
      .replace(
        new RegExp(` (\\d+|${NUM_WORDS_RE})(?: ?x)? (?:more |extra |new |another )?${m.token}(?= )`),
        (match: string, n: string, offset: number, whole: string) => {
          if (n === "do") {
            // "how do ACs work" / "do ACs use more": English verb, not Roman Urdu "two".
            const before = whole.slice(0, offset).trim().split(" ").pop() ?? "";
            const after = whole.slice(offset + match.length).trim().split(" ")[0] ?? "";
            if (DO_VERB_BEFORE.has(before) || DO_VERB_AFTER.has(after)) return match;
          }
          counts.set(m.token, Math.round(numberFrom(n)));
          return ` ${m.token}`;
        },
      )
      .replace(new RegExp(` ${m.token} x ?(\\d+)(?= )`), (_x: string, n: string) => {
        if (!counts.has(m.token)) counts.set(m.token, Math.round(Number(n)));
        return ` ${m.token}`;
      });
  }
  return { counts, rest };
}

function bareNumbersIn(text: string): number[] {
  return text
    .trim()
    .split(" ")
    .filter((w) => /^\d+(?:\.\d+)?$/.test(w))
    .map(Number)
    .filter((n) => Number.isFinite(n));
}

/** Custom appliance name: clause words minus verbs, numbers/units, window/time words and fillers. */
function extractCustomName(clause: string, bill: BillData): string {
  const withoutFields = extractFields(stripPhrases(clause, MULTI_WORD_VERBS), bill).rest;
  return withoutFields
    .trim()
    .split(" ")
    .filter((w) => w !== "" && !NAME_STOP_WORDS.has(w) && !NUMBER_WORD_SET.has(w) && !/^\d/.test(w) && !w.startsWith("clk"))
    .join(" ")
    .slice(0, 40)
    .trim();
}

/* ------------------------------------------------------------------ */
/* Working context & mutations (operate on copies only)                */
/* ------------------------------------------------------------------ */

interface WorkingContext {
  /** Step the user is replying to (a bare "5 kWh" / "90%" means the battery at the battery step). */
  step: IntakeStep;
  list: ApplianceConfig[];
  bill: BillData;
  battery: number;
  pendingId?: string;
  /** What the previous bot message's chips asked for, so bare numbers can be read. */
  lastAsk: "kw" | "h" | null;
  changes: string[];
  notes: string[];
  skipped: string[];
  nav: boolean;
  summary: boolean;
  help: boolean;
  askKwId?: string;
}

function describeUsage(a: ApplianceConfig): string {
  return `${formatDecimal(a.currentKw)} kW × ${formatDecimal(a.simulatedHoursPerDay)} h/day, ${WINDOW_LABEL[a.simulatedWindow]}`;
}

/** Names grouped with counts, in list order: ["2 × Pedestal / Ceiling Fan", "Electric Iron"]. */
function groupedNames(list: readonly ApplianceConfig[]): string[] {
  const counts = new Map<string, number>();
  for (const a of list) {
    const name = stripInstanceNumber(a.name);
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return [...counts.entries()].map(([name, n]) => (n > 1 ? `${n} × ${name}` : name));
}

/** `resultHours`: the hours after a relative change, when every target ended up the same. */
function describeFields(fields: ClauseFields, resultHours?: number): string {
  const parts: string[] = [];
  const kw = fieldKw(fields);
  if (kw !== undefined) parts.push(`${formatDecimal(kw)} kW`);
  if (fields.hours !== undefined) parts.push(`${formatDecimal(fields.hours)} h/day`);
  else if (fields.hoursDelta !== undefined) {
    const delta = `${fields.hoursDelta >= 0 ? "+" : "−"}${formatDecimal(Math.abs(fields.hoursDelta))} h`;
    parts.push(resultHours !== undefined ? `${formatDecimal(resultHours)} h/day (${delta})` : `${delta}/day each`);
  }
  if (fields.window !== undefined) parts.push(WINDOW_LABEL[fields.window]);
  return parts.join(", ");
}

function presetOverrides(preset: AppliancePreset, fields: ClauseFields) {
  const tonsName =
    preset.key === "ac_inverter" && fields.tons !== undefined && fields.tons > 0 && fields.tons * KW_PER_AC_TON <= MAX_APPLIANCE_KW
      ? `${formatDecimal(fields.tons)}-Ton Inverter AC`
      : undefined;
  return { kw: fieldKw(fields), hours: fields.hours, window: fields.window, name: tonsName };
}

/** Same edits the manual controls make; habit = also move the baseline (no saving). */
function applyFields(a: ApplianceConfig, fields: ClauseFields, habit: boolean): ApplianceConfig {
  const next: ApplianceConfig = { ...a };
  const targetHours =
    fields.hours !== undefined
      ? fields.hours
      : fields.hoursDelta !== undefined
        ? a.simulatedHoursPerDay + fields.hoursDelta
        : undefined;
  if (targetHours !== undefined) {
    const h = round2(clamp(targetHours, 0, MAX_HOURS_PER_DAY));
    next.simulatedHoursPerDay = h;
    if (habit) next.baselineHoursPerDay = h;
    next.minHours = Math.min(next.minHours, h);
    next.maxHours = Math.min(MAX_HOURS_PER_DAY, Math.max(next.maxHours, h));
  }
  if (fields.window !== undefined) {
    next.simulatedWindow = fields.window;
    if (habit) next.baselineWindow = fields.window;
  }
  const kw = fieldKw(fields);
  if (kw !== undefined) {
    next.currentKw = kw;
    next.minKw = round2(Math.min(next.minKw, kw));
    next.maxKw = round2(Math.max(next.maxKw, kw));
  }
  return next;
}

function addAppliance(ctx: WorkingContext, created: ApplianceConfig): void {
  ctx.list = [...ctx.list, created];
  ctx.changes.push(`Added ${created.name} (${describeUsage(created)})`);
}

function removeAppliances(ctx: WorkingContext, removed: readonly ApplianceConfig[]): void {
  if (removed.length === 0) return;
  const ids = new Set(removed.map((a) => a.id));
  ctx.list = ctx.list.filter((a) => !ids.has(a.id));
  if (ctx.pendingId !== undefined && ids.has(ctx.pendingId)) ctx.pendingId = undefined;
  ctx.changes.push(`Removed ${groupedNames(removed).join(", ")}`);
}

function updateAppliances(
  ctx: WorkingContext,
  targets: readonly ApplianceConfig[],
  fields: ClauseFields,
  habit: boolean,
  label: string,
): void {
  const ids = new Set(targets.map((a) => a.id));
  let changed = false;
  ctx.list = ctx.list.map((a) => {
    if (!ids.has(a.id)) return a;
    const next = applyFields(a, fields, habit);
    if (JSON.stringify(next) !== JSON.stringify(a)) changed = true;
    return next;
  });
  let resultHours: number | undefined;
  if (fields.hours === undefined && fields.hoursDelta !== undefined) {
    const hours = [...new Set(ctx.list.filter((a) => ids.has(a.id)).map((a) => a.simulatedHoursPerDay))];
    if (hours.length === 1) resultHours = hours[0];
  }
  const what = describeFields(fields, resultHours);
  if (changed) ctx.changes.push(`${label} → ${what}${habit ? " (current habit)" : ""}`);
  else if (onlyRelativeHours(fields)) ctx.notes.push(`${label} can't go ${(fields.hoursDelta ?? 0) < 0 ? "below 0" : "above 24"} hours a day.`);
  else ctx.notes.push(`${label} is already set to ${what}.`);
}

function mentionLabel(m: Mention, targets: readonly ApplianceConfig[]): string {
  return targets.length > 1 ? `${targets.length} × ${m.label}` : m.label;
}

function removeForMention(ctx: WorkingContext, m: Mention, count: number | undefined): void {
  const targets = targetsOf(m, ctx.list);
  if (targets.length === 0) {
    ctx.notes.push(`There's no ${m.label} in your list, so nothing to remove.`);
    return;
  }
  const n = count === undefined ? targets.length : clamp(count, 0, targets.length);
  if (n === 0) {
    ctx.notes.push(`Nothing removed for ${m.label}.`);
    return;
  }
  // Latest-added instances go first.
  removeAppliances(ctx, targets.slice(targets.length - n));
}

function addForMention(ctx: WorkingContext, m: Mention, count: number | undefined, fields: ClauseFields, another: boolean): void {
  if (count === 0) {
    ctx.notes.push(`Nothing added for ${m.label}.`);
    return;
  }
  const n = clamp(count ?? 1, 1, MAX_COUNT);
  for (let i = 0; i < n; i += 1) {
    const source = targetsOf(m, ctx.list)[0];
    let created: ApplianceConfig | undefined;
    if (source && (another || !m.preset)) {
      created = cloneAppliance(source, ctx.list);
      // A new unit describes what exists, so values go into baseline too (adding never saves).
      if (hasApplianceFields(fields)) created = applyFields(created, fields, true);
    } else if (m.preset) {
      created = createApplianceFromPreset(m.preset.key, ctx.list, presetOverrides(m.preset, fields));
    }
    if (!created) return;
    addAppliance(ctx, created);
  }
}

function updateForMention(ctx: WorkingContext, m: Mention, fields: ClauseFields, habit: boolean): void {
  const targets = targetsOf(m, ctx.list);
  if (targets.length === 0) {
    // "AC 1 hour less" with no AC: a relative change has nothing to apply to.
    if (m.preset && !onlyRelativeHours(fields)) {
      addAppliance(ctx, createApplianceFromPreset(m.preset.key, ctx.list, presetOverrides(m.preset, fields)));
    } else ctx.notes.push(`There's no ${m.label} in your list yet.`);
    return;
  }
  updateAppliances(ctx, targets, fields, habit, mentionLabel(m, targets));
}

function setCountForMention(ctx: WorkingContext, m: Mention, count: number, fields: ClauseFields, habit: boolean): void {
  const wanted = clamp(count, 0, MAX_COUNT);
  const before = targetsOf(m, ctx.list);
  if (wanted > before.length) {
    for (let i = before.length; i < wanted; i += 1) {
      const source = targetsOf(m, ctx.list)[0];
      const created = source
        ? cloneAppliance(source, ctx.list)
        : m.preset
          ? createApplianceFromPreset(m.preset.key, ctx.list, presetOverrides(m.preset, fields))
          : undefined;
      if (!created) break;
      ctx.list = [...ctx.list, created];
    }
  } else if (wanted < before.length) {
    const removed = new Set(before.slice(wanted).map((a) => a.id));
    ctx.list = ctx.list.filter((a) => !removed.has(a.id));
    if (ctx.pendingId !== undefined && removed.has(ctx.pendingId)) ctx.pendingId = undefined;
  }
  const after = targetsOf(m, ctx.list);
  if (after.length !== before.length) ctx.changes.push(`${m.label} count ${before.length} → ${after.length}`);
  else if (!hasApplianceFields(fields)) ctx.notes.push(`You already have ${after.length} × ${m.label}.`);
  if (hasApplianceFields(fields) && after.length > 0) updateAppliances(ctx, after, fields, habit, mentionLabel(m, after));
}

function bareMention(ctx: WorkingContext, m: Mention): void {
  const targets = targetsOf(m, ctx.list);
  if (targets.length === 0 && m.preset) addAppliance(ctx, createApplianceFromPreset(m.preset.key, ctx.list));
  else ctx.notes.push(`${m.label} is already in your list.`);
}

function addCustom(ctx: WorkingContext, clause: string, fields: ClauseFields): boolean {
  const name = extractCustomName(clause, ctx.bill);
  if (!name) return false;
  const kw = fieldKw(fields);
  const created = createCustomAppliance(
    {
      name,
      kw: kw ?? CUSTOM_DEFAULT_KW,
      hours: fields.hours ?? CUSTOM_DEFAULT_HOURS,
      window: fields.window ?? CUSTOM_DEFAULT_WINDOW,
    },
    ctx.list,
  );
  addAppliance(ctx, created);
  if (kw === undefined) {
    ctx.pendingId = created.id;
    ctx.askKwId = created.id;
  }
  return true;
}

function setBatteryCapacity(ctx: WorkingContext, kwh: number): void {
  const value = round2(clamp(kwh, 0, MAX_BATTERY_KWH));
  if (value === ctx.bill.batteryCapacityKwh) {
    ctx.notes.push(value > 0 ? `Noted: your battery is ${formatDecimal(value)} kWh.` : "Noted: no home battery.");
    return;
  }
  ctx.bill = { ...ctx.bill, batteryCapacityKwh: value };
  ctx.changes.push(value > 0 ? `Battery capacity → ${formatDecimal(value)} kWh` : "No battery (0 kWh)");
}

function handleBattery(clause: string, ctx: WorkingContext): void {
  const { fields } = extractFields(clause, ctx.bill);
  const capacity = fields.kwh ?? fields.kw;
  let allocation: number | undefined;
  if (fields.percent !== undefined) allocation = fields.percent;
  else if (hasAny(clause, FULL_WORDS)) allocation = 100;
  else if (hasAny(clause, HALF_WORDS)) allocation = 50;
  let handled = false;
  if (capacity !== undefined) {
    setBatteryCapacity(ctx, capacity);
    handled = true;
  } else if (allocation === undefined && hasAny(clause, NEGATION_WORDS)) {
    setBatteryCapacity(ctx, 0);
    handled = true;
  }
  if (allocation !== undefined) {
    const value = clamp(Math.round(allocation / 5) * 5, 0, 100);
    if (value !== ctx.battery) {
      ctx.battery = value;
      ctx.changes.push(`Battery allocation → ${value}%`);
    } else {
      ctx.notes.push(`Battery allocation is already ${value}%.`);
    }
    if (ctx.bill.batteryCapacityKwh <= 0) {
      ctx.notes.push(`There's no battery capacity on the bill yet, so this won't change the estimate until you add one (e.g. "battery 5 kWh").`);
    }
    handled = true;
  }
  // A negative value already got its own note from processClause.
  if (!handled && !fields.negative) {
    ctx.notes.push(`For the battery, tell me a share like "battery 90%" or a size like "battery 5 kWh".`);
  }
}

/** "no solar" / "solar nahi" / "exported 300 units". Only called when no appliance is named. */
function handleSolar(clause: string, ctx: WorkingContext): boolean {
  const solar = containsPhrase(clause, "solar");
  const exported = hasAny(clause, EXPORT_WORDS);
  if (!solar && !exported) return false;
  // "solar -50 units": the negative value is ignored (processClause already added the note).
  if (/ minus \d/.test(clause)) return true;
  const number = bareNumbersIn(clause)[0];
  let value: number | undefined;
  if (number !== undefined && (exported || containsPhrase(clause, "unit"))) value = clamp(Math.round(number), 0, MAX_EXPORT_UNITS);
  else if (solar && hasAny(clause, NEGATION_WORDS)) value = 0;
  if (value === undefined) return false;
  if (value === ctx.bill.unitsExportedSolar) {
    ctx.notes.push(`Solar export is already ${formatUnits(value)} units.`);
  } else {
    ctx.bill = { ...ctx.bill, unitsExportedSolar: value };
    ctx.changes.push(value > 0 ? `Solar export → ${formatUnits(value)} units` : "No solar export (0 units)");
  }
  return true;
}

/* ------------------------------------------------------------------ */
/* Clause dispatcher                                                   */
/* ------------------------------------------------------------------ */

function isPureNav(clause: string): boolean {
  if (!hasAny(clause, NAV_PHRASES)) return false;
  return stripPhrases(clause, NAV_PHRASES)
    .trim()
    .split(" ")
    .every((w) => w === "" || NAV_FILLERS.has(w));
}

function pendingAppliance(ctx: WorkingContext): ApplianceConfig | undefined {
  return ctx.pendingId === undefined ? undefined : ctx.list.find((a) => a.id === ctx.pendingId);
}

/** Clause that names no appliance: custom add, pending-appliance replies, or nothing understood. */
function processUnnamedClause(
  ctx: WorkingContext,
  clause: string,
  rest: string,
  fields: ClauseFields,
  flags: { add: boolean; remove: boolean; habit: boolean },
): void {
  const pending = pendingAppliance(ctx);
  const withFields = hasApplianceFields(fields);
  if (flags.add) {
    if (addCustom(ctx, clause, fields)) return;
    if (pending && withFields) updateAppliances(ctx, [pending], fields, flags.habit, stripInstanceNumber(pending.name));
    else ctx.notes.push(`What should I add? e.g. "add fridge" or "add heater 1.5 kw".`);
    return;
  }
  if (flags.remove) {
    const name = extractCustomName(stripPhrases(clause, [...REMOVE_EXPLICIT, ...REMOVE_NEGATION]), ctx.bill);
    if (name) ctx.notes.push(`I couldn't find "${name}" in your list, so nothing was removed.`);
    else ctx.skipped.push(clause.trim());
    return;
  }
  if (withFields) {
    if (pending) updateAppliances(ctx, [pending], fields, flags.habit, stripInstanceNumber(pending.name));
    else ctx.notes.push(`Which appliance is that for? e.g. "AC 2h" or "motor solar".`);
    return;
  }
  const number = bareNumbersIn(rest)[0];
  if (number !== undefined && pending) {
    const label = stripInstanceNumber(pending.name);
    if (ctx.lastAsk === "kw" && number > 0) updateAppliances(ctx, [pending], { kw: number }, false, label);
    else if (ctx.lastAsk === "h") updateAppliances(ctx, [pending], { hours: number }, flags.habit, label);
    else ctx.notes.push(`Is ${formatDecimal(number)} the power or the hours for ${label}? e.g. "${formatDecimal(number)} kw" or "${formatDecimal(number)} h".`);
    return;
  }
  // A clause that only carried a negative number already has its note.
  if (!fields.negative) ctx.skipped.push(clause.trim());
}

function processClause(rawClause: string, ctx: WorkingContext): void {
  if (isPureNav(rawClause)) {
    ctx.nav = true;
    return;
  }
  let clause = rawClause;
  if (TRAILING_NEXT_RE.test(clause)) {
    ctx.nav = true;
    clause = pad(clause.replace(TRAILING_NEXT_RE, " "));
  }
  const { text, mentions } = findMentions(clause, ctx.list);
  if (mentions.length === 0 && hasAny(clause, HELP_WORDS)) {
    ctx.help = true;
    return;
  }
  if (mentions.length === 0 && hasAny(clause, SUMMARY_WORDS)) {
    ctx.summary = true;
    return;
  }
  const { rest: afterFields, fields } = extractFields(text, ctx.bill);
  if (fields.negative) ctx.notes.push(NEGATIVE_NOTE);
  const explicitRemoveWord = hasAny(text, REMOVE_EXPLICIT);
  const negated = hasAny(text, REMOVE_NEGATION);
  const add = hasAny(text, ADD_PHRASES);
  // "add custom ups 0.3 kw" is an appliance, so custom adds come before battery words
  // (but "remove custom heater" / "custom heater nahi hai" are not adds).
  const customRemoval = explicitRemoveWord || (negated && !add);
  if (containsPhrase(text, "custom") && !mentions.some((m) => m.nameKey) && !customRemoval) {
    if (!addCustom(ctx, clause, fields)) ctx.notes.push(`What should I call it? e.g. "add custom water cooler 0.2 kw".`);
    return;
  }
  // Uses `text`, so battery words inside a named appliance ("Battery charger") don't count.
  const batteryStepValue = mentions.length === 0 && ctx.step === "battery_and_solar" && BATTERY_STEP_VALUE_RE.test(clause);
  if (hasAny(text, BATTERY_WORDS) || batteryStepValue) {
    handleBattery(clause, ctx);
    return;
  }
  if (mentions.length === 0 && handleSolar(clause, ctx)) return;

  const also = hasAny(text, ALSO_PHRASES);
  const another = containsPhrase(text, "another") || ANOTHER_BEFORE_MENTION_RE.test(text);
  const habit = hasAny(text, HABIT_PHRASES);
  // "AC not peak", "no AC in peak", "AC without peak": a negated peak means keep it out of the peak.
  if (fields.window === "active_peak" && (negated || containsPhrase(text, "without"))) fields.window = "off_peak";
  const withFields = hasApplianceFields(fields);
  // A remove verb next to a window moves the load ("remove AC from peak", "AC peak se hatao"); "drop AC to
  // 2 hours" trims it. Negations ("nahi", "not") next to a time/window ("peak mein nahi") are about timing too.
  const dropOnly = containsPhrase(text, "drop") && !hasAny(text, REMOVE_EXPLICIT.filter((p) => p !== "drop"));
  const remove =
    (explicitRemoveWord && fields.window === undefined && !(dropOnly && withFields)) || (negated && !withFields);
  const { counts, rest } = countsFor(stripPhrases(afterFields, MULTI_WORD_VERBS), mentions);

  if (mentions.length === 0) {
    // "heater bhi hai" (unknown appliance) still adds it as a custom one.
    processUnnamedClause(ctx, clause, rest, fields, { add: add || also || hasAny(text, ANOTHER_PHRASES), remove, habit });
    return;
  }

  // Naming other appliances ends the pending question about an earlier one.
  if (ctx.pendingId !== undefined && !mentions.some((m) => targetsOf(m, ctx.list).some((a) => a.id === ctx.pendingId))) {
    ctx.pendingId = undefined;
  }
  for (const m of mentions) {
    const count = counts.get(m.token);
    if (remove) removeForMention(ctx, m, count);
    else if (add || another) addForMention(ctx, m, count, fields, another);
    else if (count !== undefined) setCountForMention(ctx, m, count, fields, habit);
    else if (withFields) updateForMention(ctx, m, fields, habit);
    // "AC -2 hours": only a (negative) value was given and it was ignored; don't treat it as a bare mention.
    else if (!fields.negative) {
      // "AC kam chalao" / "cut the AC": a direction without an amount.
      if (hasAny(text, DOWN_VERBS) || hasAny(text, UP_VERBS)) {
        ctx.notes.push(`By how many hours? e.g. "${m.label} 1 hour less" or "${m.label} 2h".`);
      } else bareMention(ctx, m);
    }
  }
}

/* ------------------------------------------------------------------ */
/* Bot messages & quick replies                                        */
/* ------------------------------------------------------------------ */

interface Chip {
  label: string;
  value: string;
}

const APPLIANCE_QUESTION = `Which appliances do you have, and how many? e.g. "2 ACs", "add fridge", "no geyser".`;
const REFINEMENT_TEXT =
  "All set. Your plan, savings and WhatsApp message update with every change. Keep adjusting anytime: add or remove appliances, change hours or timing, or set the battery.";
const HELP_TEXT = [
  `You can type things like: "2 ACs", "add fridge 0.25kw 24h", "no geyser", "motor solar", "iron 1 hr off-peak", "AC usually 5h peak", "add heater 2kw 3h peak", "battery 90%", "battery 5 kWh", "summary" or "next".`,
  `Roman Urdu works too: "teen pankhe", "geyser nahi hai", "ek aur AC", "motor dopahar 1 baje".`,
].join("\n");
const STEP_EXAMPLES: Record<IntakeStep, readonly string[]> = {
  appliances_and_count: ["2 ACs", "add fridge", "no geyser"],
  timing_and_hours: ["motor solar", "iron 1 hr off-peak", "AC 2h"],
  battery_and_solar: ["battery 90%", "battery 5 kWh", "no battery"],
  refinement: ["add another AC", "AC 2h", "battery 100%"],
};

function appliancesLine(list: readonly ApplianceConfig[], intro: string): string {
  return list.length === 0 ? "Your appliance list is empty right now." : `${intro}: ${groupedNames(list).join(", ")}.`;
}

function billSummary(bill: BillData): string {
  const parts = [
    `${formatUnits(bill.unitsConsumedTotal)} units (${formatUnits(bill.unitsPeak)} peak / ${formatUnits(bill.unitsOffPeak)} off-peak)`,
  ];
  if (bill.unitsExportedSolar > 0) parts.push(`${formatUnits(bill.unitsExportedSolar)} solar units exported`);
  if (bill.batteryCapacityKwh > 0) parts.push(`a ${formatDecimal(bill.batteryCapacityKwh)} kWh battery`);
  parts.push(`total ${formatPkr(bill.totalBillPkr)}`);
  return `Salaam! Here's your ${providerLabel(bill)} bill for ${formatBillingMonth(bill.billingMonth)}: ${parts.join(", ")}.`;
}

function stepQuestion(step: IntakeStep, list: readonly ApplianceConfig[], bill: BillData, battery: number): string {
  switch (step) {
    case "appliances_and_count":
      return `${appliancesLine(list, "Your list")}\n${APPLIANCE_QUESTION}`;
    case "timing_and_hours": {
      const peak = resolvePeakWindow(bill);
      return `Now the timing. Your peak is ${formatTime12h(peak.start)} – ${formatTime12h(peak.end)}. Which loads can move out of it, and for how many hours a day? e.g. "motor solar", "iron 1 hr off-peak", "AC 2h". Add "usually" to describe a current habit (e.g. "AC usually 5h peak").`;
    }
    case "battery_and_solar": {
      const lines =
        bill.batteryCapacityKwh > 0
          ? [
              `Your ${formatDecimal(bill.batteryCapacityKwh)} kWh battery reserves ${formatDecimal(battery)}% for the evening peak (30% is already reflected in the bill). Want more? e.g. "battery 90%".`,
            ]
          : [`Do you have a home battery? e.g. "battery 5 kWh" or "no battery".`];
      if (bill.unitsExportedSolar > 0) {
        lines.push(
          `You export ${formatUnits(bill.unitsExportedSolar)} solar units a month, so loads moved into 11 AM – 3 PM use that free solar first.`,
        );
      }
      return lines.join("\n");
    }
    case "refinement":
      return REFINEMENT_TEXT;
  }
}

function summaryText(list: readonly ApplianceConfig[], bill: BillData, battery: number): string {
  const lines = list.length === 0 ? ["No appliances in your list yet."] : list.map((a) => `• ${a.name} — ${describeUsage(a)}`);
  const batteryLine =
    bill.batteryCapacityKwh > 0
      ? `Battery: ${formatDecimal(bill.batteryCapacityKwh)} kWh, ${formatDecimal(battery)}% reserved for the evening peak.`
      : `Battery: none on the bill yet (allocation ${formatDecimal(battery)}%).`;
  return ["Here's your current setup:", ...lines, batteryLine].join("\n");
}

/** Text a chip sends to target an appliance: its own name if renamed/custom, else the preset short label. */
function chipTarget(a: ApplianceConfig): string {
  const kind = applianceKindOf(a);
  return kind === "custom" || applianceShortLabel(a) !== getPreset(kind).shortLabel
    ? nameKeyOf(a)
    : getPreset(kind).shortLabel.toLowerCase();
}

const SHIFT_PREFERENCE: readonly (AppliancePresetKey | "custom")[] = ["water_motor", "electric_iron", "washing_machine", "microwave_oven"];

/** Chips for a step. Every chip either changes something or advances the step (no "already set" taps). */
function stepChips(step: IntakeStep, list: readonly ApplianceConfig[], bill: BillData, battery: number): Chip[] {
  const countOf = (key: AppliancePresetKey): number => list.filter((a) => applianceKindOf(a) === key).length;
  const shortOf = (key: AppliancePresetKey): string => getPreset(key).shortLabel.toLowerCase();
  const chips: Chip[] = [];
  switch (step) {
    case "appliances_and_count": {
      if (countOf("ac_inverter") === 1) chips.push({ label: "2 ACs", value: "2 acs" });
      const removable: AppliancePresetKey[] = ["electric_geyser", "electric_iron", "washing_machine"];
      for (const key of removable.filter((k) => countOf(k) > 0).slice(0, 2)) {
        chips.push({ label: `No ${shortOf(key)}`, value: `remove ${shortOf(key)}` });
      }
      const addable: AppliancePresetKey[] = ["fridge_freezer", "fan", "microwave_oven", "deep_freezer"];
      for (const key of addable.filter((k) => countOf(k) === 0).slice(0, 2)) {
        chips.push({ label: `Add ${shortOf(key)}`, value: `add ${shortOf(key)}` });
      }
      chips.push({ label: "Looks right, next", value: "next" });
      break;
    }
    case "timing_and_hours": {
      const rank = (a: ApplianceConfig): number => {
        const i = SHIFT_PREFERENCE.indexOf(applianceKindOf(a));
        return i === -1 ? SHIFT_PREFERENCE.length : i;
      };
      const movable = list
        .filter((a) => a.simulatedWindow === "active_peak" && applianceKindOf(a) !== "ac_inverter")
        .sort((a, b) => rank(a) - rank(b));
      const seen = new Set<string>();
      for (const a of movable) {
        const target = chipTarget(a);
        if (seen.size >= 3 || seen.has(target) || target === "") continue;
        seen.add(target);
        const short = applianceShortLabel(a);
        chips.push(
          bill.unitsExportedSolar > 0
            ? { label: `${short} → Solar`, value: `${target} solar` }
            : { label: `${short} → Off-peak`, value: `${target} offpeak` },
        );
      }
      const ac = list.find(
        (a) => applianceKindOf(a) === "ac_inverter" && a.simulatedWindow === "active_peak" && a.simulatedHoursPerDay >= 1,
      );
      if (ac) chips.push({ label: "AC −1 hr", value: `ac ${formatDecimal(round2(ac.simulatedHoursPerDay - 1))} h` });
      chips.push({ label: "Next", value: "next" });
      break;
    }
    case "battery_and_solar": {
      if (bill.batteryCapacityKwh > 0) {
        for (const pct of [90, 60, 30].filter((p) => p !== battery)) {
          chips.push({ label: `Battery ${pct}%`, value: `battery ${pct}%` });
        }
      } else {
        // The bill already has no battery, so "No battery" answers the question and moves on.
        chips.push(
          { label: "I have a 5 kWh battery", value: "battery 5 kwh" },
          { label: "No battery", value: "no battery, next" },
        );
      }
      chips.push({ label: "Next", value: "next" });
      break;
    }
    case "refinement": {
      chips.push({ label: "Add another AC", value: "add another ac" });
      if (countOf("fridge_freezer") === 0) chips.push({ label: "Add fridge", value: "add fridge" });
      if (countOf("electric_geyser") > 0) chips.push({ label: "Remove geyser", value: "remove geyser" });
      if (bill.batteryCapacityKwh > 0 && battery !== 100) chips.push({ label: "Battery 100%", value: "battery 100%" });
      chips.push({ label: "Show summary", value: "summary" });
      break;
    }
  }
  return chips;
}

function toQuickReplies(messageId: string, chips: readonly Chip[]): IntakeQuickReply[] {
  return chips.slice(0, MAX_QUICK_REPLIES).map((c, i) => ({ id: `${messageId}_qr_${i}`, label: c.label, value: c.value }));
}

/* ------------------------------------------------------------------ */
/* Public API                                                          */
/* ------------------------------------------------------------------ */

export function createInitialIntakeBot(bill: BillData, appliances: ApplianceConfig[]): IntakeBotState {
  const id = "msg_1";
  const text = [billSummary(bill), appliancesLine(appliances, "Appliances I'm starting with"), APPLIANCE_QUESTION].join("\n");
  return {
    step: "appliances_and_count",
    // Step-1 chips do not depend on the battery allocation; the default is passed for completeness.
    messages: [
      {
        id,
        role: "bot",
        text,
        quickReplies: toQuickReplies(id, stepChips("appliances_and_count", appliances, bill, DEFAULT_BATTERY_PEAK_ALLOCATION_PERCENT)),
      },
    ],
  };
}

export function processIntakeUserReply(params: ProcessIntakeParams): ProcessIntakeResult {
  const { state, bill, appliances, batteryAllocation } = params;
  const text = params.userText.slice(0, MAX_INPUT_CHARS);
  if (isBlank(text)) return { nextState: state, nextAppliances: appliances, nextBatteryAllocation: batteryAllocation };
  if (hasAny(normalizeForMatch(text), RESTART_PHRASES)) {
    return { nextState: createInitialIntakeBot(bill, appliances), nextAppliances: appliances, nextBatteryAllocation: batteryAllocation };
  }

  const lastBot = [...state.messages].reverse().find((m) => m.role === "bot");
  const askValues = (lastBot?.quickReplies ?? []).map((q) => q.value.trim().toLowerCase());
  const lastAsk = askValues.some((v) => /\d ?kw$/.test(v)) ? "kw" : askValues.some((v) => /\d ?h$/.test(v)) ? "h" : null;
  const pendingId = appliances.some((a) => a.id === state.pendingApplianceId) ? state.pendingApplianceId : undefined;
  const ctx: WorkingContext = {
    step: state.step,
    list: appliances,
    bill,
    battery: batteryAllocation,
    pendingId,
    lastAsk,
    changes: [],
    notes: [],
    skipped: [],
    nav: false,
    summary: false,
    help: false,
  };

  const clauses = shareListValues(splitIntoClauses(text), appliances, bill);
  if (clauses.length === 0 && text.includes("?")) ctx.help = true;
  for (const clause of clauses) processClause(clause, ctx);

  const recognized =
    ctx.changes.length > 0 || ctx.notes.length > 0 || ctx.nav || ctx.summary || ctx.help || ctx.askKwId !== undefined;
  const step: IntakeStep = ctx.nav ? nextIntakeStep(state.step) : state.step;
  const userId = `msg_${state.messages.length + 1}`;
  const botId = `msg_${state.messages.length + 2}`;

  let botText: string;
  let chips: Chip[];
  if (!recognized) {
    const examples = STEP_EXAMPLES[state.step].map((e) => `"${e}"`);
    botText = `Sorry, I didn't catch that. Try something like ${examples.slice(0, -1).join(", ")} or ${examples[examples.length - 1]}.`;
    chips = stepChips(state.step, ctx.list, ctx.bill, ctx.battery);
  } else {
    const parts: string[] = [];
    if (ctx.changes.length > 0) parts.push(ctx.changes.length === 1 ? "Done." : `Done, ${ctx.changes.length} updates.`);
    parts.push(...new Set(ctx.notes));
    if (ctx.skipped.length > 0) parts.push(`I skipped "${ctx.skipped.join('", "')}" as I wasn't sure what it meant.`);
    if (ctx.summary) parts.push(summaryText(ctx.list, ctx.bill, ctx.battery));
    if (ctx.help) parts.push(HELP_TEXT);
    const asked = ctx.askKwId === undefined ? undefined : ctx.list.find((a) => a.id === ctx.askKwId);
    if (asked) {
      parts.push(
        `How much power does ${asked.name} draw? Tap a chip or type e.g. "0.3 kw" or "300 w". I've used ${formatDecimal(asked.currentKw)} kW for now.`,
      );
      chips = KW_ASK_VALUES.map((value) => ({ label: value.replace("kw", "kW"), value }));
    } else {
      if (step !== state.step) parts.push("Great, next step.");
      parts.push(stepQuestion(step, ctx.list, ctx.bill, ctx.battery));
      chips = stepChips(step, ctx.list, ctx.bill, ctx.battery);
    }
    botText = parts.join("\n");
  }

  const userMessage: BillIntakeMessage = { id: userId, role: "user", text: text.trim() };
  const botMessage: BillIntakeMessage = {
    id: botId,
    role: "bot",
    text: botText,
    quickReplies: toQuickReplies(botId, chips),
    ...(ctx.changes.length > 0 ? { appliedSummary: ctx.changes.join(" · ") } : {}),
  };

  const patch: Partial<BillData> = {};
  if (ctx.bill.batteryCapacityKwh !== bill.batteryCapacityKwh) patch.batteryCapacityKwh = ctx.bill.batteryCapacityKwh;
  if (ctx.bill.unitsExportedSolar !== bill.unitsExportedSolar) patch.unitsExportedSolar = ctx.bill.unitsExportedSolar;

  const nextState: IntakeBotState = {
    step,
    messages: [...state.messages, userMessage, botMessage],
    ...(ctx.pendingId !== undefined ? { pendingApplianceId: ctx.pendingId } : {}),
  };
  return {
    nextState,
    nextAppliances: ctx.list,
    nextBatteryAllocation: ctx.battery,
    ...(Object.keys(patch).length > 0 ? { nextBillPatch: patch } : {}),
  };
}
