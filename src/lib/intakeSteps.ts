/** Shared step metadata for the Usage Intake Bot (engine + UI). */

import type { IntakeStep } from "@/types/bijli";

export const INTAKE_STEP_ORDER: readonly IntakeStep[] = [
  "appliances_and_count",
  "timing_and_hours",
  "battery_and_solar",
  "refinement",
];

export const INTAKE_STEP_LABEL: Record<IntakeStep, string> = {
  appliances_and_count: "Appliances & count",
  timing_and_hours: "Timing & hours",
  battery_and_solar: "Battery & solar",
  refinement: "Fine-tune anytime",
};

/** 1-based position for "Step 2 of 4" style indicators. */
export function intakeStepNumber(step: IntakeStep): number {
  return INTAKE_STEP_ORDER.indexOf(step) + 1;
}

export function nextIntakeStep(step: IntakeStep): IntakeStep {
  const i = INTAKE_STEP_ORDER.indexOf(step);
  return INTAKE_STEP_ORDER[Math.min(INTAKE_STEP_ORDER.length - 1, i + 1)];
}
