import { DEFAULT_APPLIANCES } from "@/data/appliances";
import type { ApplianceConfig } from "@/types/bijli";

/**
 * Hero demo plan for the KE Solar ToU (640u) sample: water motor and iron moved to
 * solar hours, AC trimmed 3.0 → 2.0 h/day, battery at 90%. With self-consumption and
 * marginal-rate pricing this takes the bill from Rs. 34,850 to Rs. 26,114.
 */
export const HERO_DEMO_BATTERY_ALLOCATION = 90;

export const HERO_DEMO_APPLIANCES: ApplianceConfig[] = DEFAULT_APPLIANCES.map((a) => {
  if (a.id === "water_motor" || a.id === "electric_iron") return { ...a, simulatedWindow: "solar_daytime" };
  if (a.id === "ac_inverter") return { ...a, simulatedHoursPerDay: 2.0 };
  return a;
});

/** Sample bill the hero plan belongs to. */
export const HERO_DEMO_BILL_ID = "ke_solar_tou_640";
