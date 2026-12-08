/**
 * Coerces loosely-typed extraction output (vision model JSON, API responses)
 * into a safe `ParsedBillFields`. Shared by the API route and the client.
 */

import type { ParsedBillFields, ProviderType, SeasonType } from "@/types/bijli";

const NUMERIC_KEYS = [
  "unitsConsumedTotal",
  "unitsPeak",
  "unitsOffPeak",
  "unitsExportedSolar",
  "batteryCapacityKwh",
  "energyChargesPkr",
  "taxesAndSurchargesPkr",
  "totalBillPkr",
] as const satisfies readonly (keyof ParsedBillFields)[];

export type NumericBillKey = (typeof NUMERIC_KEYS)[number];
export const NUMERIC_BILL_KEYS: readonly NumericBillKey[] = NUMERIC_KEYS;

const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Accepts numbers or strings like "Rs. 28,430" / "640 kWh"; returns a finite value ≥ 0. */
export function toNonNegativeNumber(value: unknown): number {
  if (typeof value === "number") return Number.isFinite(value) && value > 0 ? value : 0;
  if (typeof value === "string") {
    const cleaned = value.replace(/,/g, "").match(/-?\d+(\.\d+)?/);
    const n = cleaned ? Number(cleaned[0]) : NaN;
    return Number.isFinite(n) && n > 0 ? n : 0;
  }
  return 0;
}

function toProvider(value: unknown): ProviderType {
  if (typeof value !== "string") return "WAPDA_DISCO";
  const v = value.toLowerCase();
  return v.includes("k-electric") || v.includes("k electric") || v === "ke" || v.includes("karachi")
    ? "K-Electric"
    : "WAPDA_DISCO";
}

/** Apr–Oct is summer, Nov–Mar winter (matches the K-Electric ToU seasons). */
export function seasonForMonth(billingMonth: string): SeasonType | null {
  if (!MONTH_PATTERN.test(billingMonth)) return null;
  const month = Number(billingMonth.slice(5, 7));
  return month >= 4 && month <= 10 ? "summer" : "winter";
}

function toBillingMonth(value: unknown, fallback: string): string {
  if (typeof value !== "string") return fallback;
  const trimmed = value.trim();
  if (MONTH_PATTERN.test(trimmed)) return trimmed;
  const m = trimmed.match(/^(\d{4})[-/](\d{1,2})/);
  if (m) {
    const candidate = `${m[1]}-${m[2].padStart(2, "0")}`;
    if (MONTH_PATTERN.test(candidate)) return candidate;
  }
  return fallback;
}

export function isValidBillingMonth(value: string): boolean {
  return MONTH_PATTERN.test(value);
}

/**
 * Normalise raw extraction output. Fills obvious gaps:
 * - total units from peak + off-peak (or off-peak from total when no ToU split),
 * - total bill from energy + taxes.
 */
export function coerceParsedBillFields(raw: unknown, fallbackMonth: string): ParsedBillFields {
  const r = isRecord(raw) ? raw : {};
  const num = (key: NumericBillKey) => Math.round(toNonNegativeNumber(r[key]) * 100) / 100;

  const billingMonth = toBillingMonth(r.billingMonth, fallbackMonth);
  const season: SeasonType =
    r.season === "summer" || r.season === "winter" ? r.season : (seasonForMonth(billingMonth) ?? "winter");

  let unitsConsumedTotal = num("unitsConsumedTotal");
  const unitsPeak = num("unitsPeak");
  let unitsOffPeak = num("unitsOffPeak");
  if (unitsPeak + unitsOffPeak === 0 && unitsConsumedTotal > 0) {
    unitsOffPeak = unitsConsumedTotal;
  } else if (unitsConsumedTotal === 0) {
    unitsConsumedTotal = unitsPeak + unitsOffPeak;
  }

  const energyChargesPkr = num("energyChargesPkr");
  const taxesAndSurchargesPkr = num("taxesAndSurchargesPkr");
  const totalBillPkr = num("totalBillPkr") || energyChargesPkr + taxesAndSurchargesPkr;

  return {
    provider: toProvider(r.provider),
    season,
    billingMonth,
    unitsConsumedTotal,
    unitsPeak,
    unitsOffPeak,
    unitsExportedSolar: num("unitsExportedSolar"),
    batteryCapacityKwh: num("batteryCapacityKwh"),
    energyChargesPkr,
    taxesAndSurchargesPkr,
    totalBillPkr,
  };
}
