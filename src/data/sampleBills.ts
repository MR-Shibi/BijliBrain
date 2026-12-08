import type { BillData } from "@/types/bijli";

/** Demo bills for the planner. Sample data, not real customer records. */
export const SAMPLE_BILLS: BillData[] = [
  {
    id: "ke_solar_tou_640",
    title: "K-Electric Solar + Battery ToU (640 Units)",
    provider: "K-Electric",
    season: "winter",
    billingMonth: "2026-11",
    unitsConsumedTotal: 640,
    unitsPeak: 210,
    unitsOffPeak: 430,
    unitsExportedSolar: 380,
    batteryCapacityKwh: 5,
    energyChargesPkr: 28430,
    taxesAndSurchargesPkr: 6420,
    totalBillPkr: 34850,
  },
  {
    id: "wapda_standard_435",
    title: "WAPDA / DISCO Standard Meter (435 Units)",
    provider: "WAPDA_DISCO",
    season: "winter",
    billingMonth: "2026-11",
    unitsConsumedTotal: 435,
    unitsPeak: 145,
    unitsOffPeak: 290,
    unitsExportedSolar: 0,
    batteryCapacityKwh: 0,
    energyChargesPkr: 17495,
    taxesAndSurchargesPkr: 4120,
    totalBillPkr: 21615,
  },
];
