import type { DomesticSlab, PeakWindowConfig, SeasonType } from "@/types/bijli";

/**
 * Illustrative tariff data for educational simulation only.
 * Not an official NEPRA / K-Electric / DISCO schedule — always check your
 * actual bill and the latest notified tariff.
 */

/** K-Electric Time-of-Use peak windows by season. */
export const KE_TOU: Record<SeasonType, PeakWindowConfig> = {
  winter: {
    label: "Nov–Mar (Winter)",
    start: "18:00",
    end: "22:00",
    durationHours: 4,
  },
  summer: {
    label: "Apr–Oct (Summer)",
    start: "18:30",
    end: "22:30",
    durationHours: 4,
  },
};

/** Generic WAPDA / DISCO peak window (used when no custom window is set). */
export const WAPDA_DEFAULT_TOU: PeakWindowConfig = {
  label: "DISCO Standard Peak",
  start: "18:00",
  end: "22:00",
  durationHours: 4,
};

/** Monthly units at or below which a household keeps protected status. */
export const PROTECTED_SLAB_LIMIT = 200;

/**
 * Domestic slab schedule.
 * The 1–100 and 101–200 rates are illustrative protected-consumer rates
 * (not specified in the Phase 1 brief); 201+ rates are per the brief.
 */
export const DOMESTIC_SLABS: readonly DomesticSlab[] = [
  { label: "1–100", minUnits: 1, maxUnits: 100, ratePkrPerKwh: 10.54, isProtected: true },
  { label: "101–200", minUnits: 101, maxUnits: PROTECTED_SLAB_LIMIT, ratePkrPerKwh: 13.01, isProtected: true },
  { label: "201–300", minUnits: 201, maxUnits: 300, ratePkrPerKwh: 33.1, isProtected: false },
  { label: "301–400", minUnits: 301, maxUnits: 400, ratePkrPerKwh: 37.5, isProtected: false },
  { label: "401–500", minUnits: 401, maxUnits: 500, ratePkrPerKwh: 40.22, isProtected: false },
  { label: "501–600", minUnits: 501, maxUnits: 600, ratePkrPerKwh: 42.5, isProtected: false },
  { label: "601–700", minUnits: 601, maxUnits: 700, ratePkrPerKwh: 45.0, isProtected: false },
  { label: "700+", minUnits: 701, maxUnits: null, ratePkrPerKwh: 49.5, isProtected: false },
];

/** ToU peak-hour energy rate (Rs./kWh). */
export const TOU_PEAK_RATE_PKR = 52.0;

/** ToU off-peak energy rate (Rs./kWh). */
export const TOU_OFF_PEAK_RATE_PKR = 38.5;

/** 2026 net-billing solar export buyback credit (Rs./kWh). */
export const SOLAR_BUYBACK_RATE_2026_PKR = 21.5;
