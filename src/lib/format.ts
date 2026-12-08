/** Display helpers. Fixed "en-US" grouping keeps server and client output identical. */

const numberFormat = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const decimalFormat = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });

export function formatPkr(value: number): string {
  return `Rs. ${numberFormat.format(Math.round(value))}`;
}

export function formatUnits(value: number): string {
  return numberFormat.format(Math.round(value));
}

/** Up to 2 decimals: kW, hours, kWh (0.75 stays 0.75). */
export function formatDecimal(value: number): string {
  return decimalFormat.format(value);
}

/** "18:30" → "6:30 PM" */
export function formatTime12h(hhmm: string): string {
  const [hStr, mStr = "00"] = hhmm.split(":");
  const h = Number(hStr);
  if (!Number.isFinite(h)) return hhmm;
  const suffix = h >= 12 ? "PM" : "AM";
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${hour12}:${mStr.padStart(2, "0")} ${suffix}`;
}
