"use client";

import { ChevronDown, ShieldCheck, TriangleExclamationPoint } from "lucide-react";
import ExtrudedBillChart, { ENERGY_COLOR, TAXES_COLOR, type BillColumn } from "@/components/instruments/ExtrudedBillChart";
import SlabStaircase from "@/components/instruments/SlabStaircase";
import TiltPanel from "@/components/instruments/TiltPanel";
import { PROTECTED_SLAB_LIMIT } from "@/data/tariffs";
import { formatDecimal, formatPkr, formatUnits } from "@/lib/format";
import type { SimulationResult } from "@/types/bijli";

/** Show the protected-threshold note when net units are this close to 200. */
const PROTECTED_NOTE_MAX_UNITS = 260;

const LEGEND = [
  { label: "Energy Charges (PKR)", color: ENERGY_COLOR, hatched: false },
  { label: "Taxes & Surcharges (PKR)", color: TAXES_COLOR, hatched: true },
] as const;

/** "Rs. 28,430" → the figure without the prefix, for split-size KPI rendering. */
const figure = (value: number) => formatPkr(value).replace("Rs. ", "");

interface ResultsDashboardProps {
  result: SimulationResult;
}

export default function ResultsDashboard({ result }: ResultsDashboardProps) {
  const { baseline, simulated, monthlyEnergySavingsRange: range } = result;
  const costIncrease = Math.max(0, simulated.energyCostPkr - baseline.energyCostPkr);

  const columns: BillColumn[] = [
    { name: "Original Bill", energy: baseline.energyCostPkr, taxes: baseline.taxesPkr, total: baseline.totalBillPkr },
    { name: "Simulated Bill", energy: simulated.energyCostPkr, taxes: simulated.taxesPkr, total: simulated.totalBillPkr },
  ];

  const unitsToProtected = simulated.netBillableUnits - PROTECTED_SLAB_LIMIT;

  return (
    <section className="space-y-5" aria-labelledby="results-title">
      <h2 id="results-title" className="sr-only">
        Simulation results
      </h2>

      {/* Hero savings: the only panel with an emerald edge-light */}
      <TiltPanel>
        <div className="panel relative overflow-hidden p-5 shadow-[inset_0_2px_0_var(--emerald),inset_0_14px_22px_-16px_rgba(16,185,129,0.35),inset_0_-1px_0_rgba(0,0,0,0.5),1px_2px_2px_rgba(0,0,0,0.55),8px_18px_40px_-12px_rgba(0,0,0,0.7)] sm:p-6">
          <p className="eyebrow !text-lit-soft">Likely monthly energy savings</p>

          {/* engraved KPI plate */}
          <div className="mt-3 rounded-[10px] bg-[#0d1424] px-4 py-4 shadow-[inset_0_1px_2px_rgba(0,0,0,0.6),inset_0_0_0_1px_rgba(0,0,0,0.3),0_1px_0_rgba(255,255,255,0.05)]">
            <p className="num flex flex-wrap items-baseline gap-x-2 leading-none" aria-live="polite">
              <span className="text-[24px] font-medium text-muted">Rs.</span>
              <span className="text-[40px] font-semibold tracking-tight text-lit-soft sm:text-[60px]">{figure(range.likely)}</span>
              <span className="text-[18px] font-medium text-muted">/mo</span>
            </p>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="well p-3">
              <p className="eyebrow">Conservative – Optimistic</p>
              <p className="num mt-1 text-[15px] font-medium leading-snug text-ink">
                <span className="whitespace-nowrap">{formatPkr(range.conservative)} –</span>{" "}
                <span className="whitespace-nowrap">
                  {formatPkr(range.optimistic)}
                  <span className="text-[13px] text-muted">/mo</span>
                </span>
              </p>
            </div>
            <div className="well p-3">
              <p className="eyebrow">Annualized If Pattern Continues</p>
              <p className="num mt-1 text-[15px] font-medium leading-snug text-ink">
                {formatPkr(result.annualizedEnergySavingsLikely)}
                <span className="text-[13px] text-muted">/yr</span>
              </p>
            </div>
          </div>

          {costIncrease > 0 ? (
            <p className="mt-3 flex items-center gap-2 rounded-lg bg-hot-fill px-3 py-2 text-[13px] font-medium text-hot-soft">
              <TriangleExclamationPoint className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden />
              These changes add about <span className="num">{formatPkr(costIncrease)}/mo</span> to energy charges.
            </p>
          ) : range.likely === 0 ? (
            <p className="mt-3 text-[13px] text-muted">No savings yet. Try moving a heavy load out of the evening peak.</p>
          ) : null}
        </div>
      </TiltPanel>

      {/* Slab status: isometric staircase */}
      <div className="panel p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="eyebrow">Slab status</p>
          {result.slabDropped ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-lit-fill px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-lit-soft">
              <span className="led" aria-hidden />
              Slab-drop unlocked
            </span>
          ) : null}
        </div>

        <p className="mt-2 text-[24px] font-semibold leading-tight text-ink">
          <span className="num">{simulated.slabLabel}</span> units slab
        </p>

        <SlabStaircase
          baselineUnits={baseline.netBillableUnits}
          simulatedUnits={simulated.netBillableUnits}
          className="mt-3 h-auto w-full max-w-[420px]"
        />
        <p className="eyebrow mt-1">Slab ceiling, units</p>

        <p className="mt-3 text-[13px] text-muted">
          Net billable units: <strong className="num font-medium text-ink">{formatUnits(baseline.netBillableUnits)}</strong> →{" "}
          <strong className="num font-medium text-ink">{formatUnits(simulated.netBillableUnits)}</strong>
          {simulated.unitsOverSlab > 0 ? (
            <>
              {" "}
              · <strong className="num font-medium text-ink">{formatUnits(simulated.unitsOverSlab)}</strong> units above the{" "}
              <span className="num">{formatUnits(simulated.slabLimit)}</span>-unit boundary
            </>
          ) : null}
        </p>
        <p className="mt-1 text-[13px] text-muted">{result.slabDropMessage}</p>

        {simulated.netBillableUnits <= PROTECTED_NOTE_MAX_UNITS ? (
          <p
            className={`mt-3 flex items-start gap-2 rounded-lg px-3 py-2 text-[13px] font-medium ${
              unitsToProtected <= 0 ? "bg-lit-deep text-lit-soft" : "bg-peak-fill text-peak-soft"
            }`}
          >
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden />
            <span>
              <strong className="font-semibold text-ink">{PROTECTED_SLAB_LIMIT}-Unit Protected Threshold:</strong>{" "}
              {unitsToProtected <= 0
                ? `within the limit (${formatUnits(-unitsToProtected)} units of headroom). Stay here 6 months in a row to keep protected rates.`
                : `${formatUnits(unitsToProtected)} units above. Cut these to qualify for protected rates.`}
            </span>
          </p>
        ) : null}
      </div>

      {/* Peak snapshot: three readouts in one recessed strip */}
      <div className="well grid grid-cols-3 divide-x divide-hairline">
        <Readout label="Evening peak units" value={`${formatUnits(baseline.peakGridUnits)} → ${formatUnits(simulated.peakGridUnits)}`} tone="peak" />
        <Readout label="Peak units reduced" value={formatUnits(result.peakUnitsReduced)} tone="lit" />
        <Readout
          label="Battery / solar kWh"
          value={`${formatDecimal(simulated.batteryPeakOffsetKwh)} / ${formatDecimal(simulated.solarSelfConsumedAddedKwh)}`}
          tone="neutral"
        />
      </div>

      {/* Before vs After */}
      <div className="panel p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
          <h3 className="text-[18px] font-semibold text-ink">Original vs Simulated Bill</h3>
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-muted" aria-label="Chart legend">
            {LEGEND.map((s) => (
              <li key={s.label} className="flex items-center gap-1.5">
                <span
                  className="h-3 w-3 rounded-[2px]"
                  style={{
                    backgroundColor: s.color,
                    backgroundImage: s.hatched
                      ? "repeating-linear-gradient(135deg, rgba(15,23,42,0.55) 0 2px, transparent 2px 5px)"
                      : undefined,
                  }}
                  aria-hidden
                />
                {s.label}
              </li>
            ))}
          </ul>
        </div>

        <div className="mt-3">
          <ExtrudedBillChart columns={columns} />
        </div>

        <p className="mt-3 text-[13px] leading-relaxed text-muted">
          Estimated energy savings: <span className="num text-ink">{formatPkr(range.likely)}</span>; final-bill impact may differ due to
          taxes, surcharges, and fuel/quarterly adjustments.
        </p>

        <table className="mt-4 w-full text-[11px] min-[360px]:text-[13px]">
          <caption className="sr-only">Original vs simulated bill, in PKR</caption>
          <thead>
            <tr className="eyebrow border-b border-hairline text-left">
              <th scope="col" className="py-2 font-semibold">
                PKR
              </th>
              <th scope="col" className="py-2 text-right font-semibold">
                Original
              </th>
              <th scope="col" className="py-2 text-right font-semibold">
                Simulated
              </th>
              <th scope="col" className="py-2 text-right font-semibold">
                Change
              </th>
            </tr>
          </thead>
          <tbody>
            <TableRow label="Energy charges" before={baseline.energyCostPkr} after={simulated.energyCostPkr} />
            <TableRow label="Taxes & surcharges" before={baseline.taxesPkr} after={simulated.taxesPkr} />
            <TableRow label="Total" before={baseline.totalBillPkr} after={simulated.totalBillPkr} bold />
          </tbody>
        </table>
      </div>

      {/* Assumptions: quiet, low tier */}
      <details className="group rounded-[10px] bg-panel px-4 py-3 text-[13px] text-muted shadow-[var(--shadow-panel-low)]">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 font-semibold text-ink lg:min-h-8 [&::-webkit-details-marker]:hidden">
          Assumptions behind these numbers
          <ChevronDown className="h-4 w-4 text-muted transition-transform duration-200 ease-machine group-open:rotate-180" strokeWidth={1.5} aria-hidden />
        </summary>
        <p className="mt-2 leading-relaxed">{result.assumptionsSummary}</p>
      </details>
    </section>
  );
}

function Readout({ label, value, tone }: { label: string; value: string; tone: "peak" | "lit" | "neutral" }) {
  const valueClass = { peak: "text-peak-soft", lit: "text-lit-soft", neutral: "text-ink" }[tone];
  return (
    <div className="px-3 py-3">
      <p className="eyebrow leading-tight">{label}</p>
      <p className={`num mt-1.5 whitespace-nowrap text-[15px] font-medium sm:text-[18px] ${valueClass}`}>{value}</p>
    </div>
  );
}

function TableRow({ label, before, after, bold = false }: { label: string; before: number; after: number; bold?: boolean }) {
  const diff = after - before;
  return (
    <tr className={`border-b border-hairline ${bold ? "font-semibold text-ink" : "text-ink"}`}>
      <th scope="row" className={`py-2 text-left ${bold ? "font-semibold" : "font-medium text-muted"}`}>
        {label}
      </th>
      <td className="num py-2 text-right">{formatPkr(before)}</td>
      <td className="num py-2 text-right">{formatPkr(after)}</td>
      <td className={`num py-2 text-right ${diff < 0 ? "text-lit-soft" : diff > 0 ? "text-hot-soft" : "text-muted"}`}>
        {diff === 0 ? "—" : `${diff < 0 ? "−" : "+"}${formatPkr(Math.abs(diff))}`}
      </td>
    </tr>
  );
}
