"use client";

import { ChevronDown, ShieldCheck, Sparkles, TrendingDown, TriangleExclamationPoint } from "lucide-react";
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

  const mixSegments = [
    { label: "Peak", value: simulated.peakGridUnits, color: "#fb7185" },
    { label: "Off-Peak", value: simulated.offPeakGridUnits, color: "#3b82f6" },
    { label: "Solar", value: simulated.solarSelfConsumedAddedKwh, color: "#22c55e" },
    { label: "Battery", value: simulated.batteryPeakOffsetKwh, color: "#facc15" },
  ].filter((seg) => seg.value > 0);
  const mixTotal = mixSegments.reduce((sum, seg) => sum + seg.value, 0);

  return (
    <section className="space-y-5" aria-labelledby="results-title">
      <h2 id="results-title" className="sr-only">
        Simulation results
      </h2>

      {/* Hero savings card */}
      <TiltPanel>
        <div className="relative overflow-hidden rounded-[26px] border border-white/[0.08] bg-gradient-to-br from-[#1C252E] via-[#141A20] to-[#11161C] p-5 shadow-[0_16px_40px_rgba(0,0,0,0.48)] sm:p-6">
          <svg
            aria-hidden
            viewBox="0 0 260 180"
            fill="none"
            className="pointer-events-none absolute -right-8 -top-6 h-48 w-64 opacity-[0.09]"
          >
            <path d="M10 150C70 80 140 165 250 35" stroke="#22C55E" strokeWidth="1.75" />
            <path d="M20 170C85 100 155 180 260 55" stroke="white" strokeWidth="1.25" />
            <path d="M0 125C60 55 130 140 240 15" stroke="white" strokeWidth="1.25" />
          </svg>

          <div className="relative flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#1DB954]/15 text-[#4ADE80] ring-1 ring-[#22C55E]/35">
              <TrendingDown className="h-4 w-4" strokeWidth={2} aria-hidden />
            </span>
            <p className="eyebrow !text-slate-300">Likely monthly energy savings</p>
          </div>

          <p className="num relative mt-3 flex flex-wrap items-baseline gap-x-2 leading-none" aria-live="polite">
            <span className="text-[22px] font-medium text-muted">Rs.</span>
            <span className="text-[40px] font-bold tracking-tight text-[#4ADE80] sm:text-[54px]">{figure(range.likely)}</span>
            <span className="text-[18px] font-medium text-muted">/mo</span>
          </p>

          {/* 3 mini accent chips */}
          <div className="relative mt-4 grid grid-cols-3 gap-2">
            <div className="rounded-xl border border-white/[0.08] bg-gradient-to-br from-[#1E293B] via-[#17202A] to-[#0F172A] px-2.5 py-2">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Slab</p>
              <p className="num mt-0.5 truncate text-xs font-bold text-white">{simulated.slabLabel}</p>
            </div>
            <div className="rounded-xl border border-[#FB7185]/20 bg-gradient-to-br from-[#2C1A24] via-[#1D1622] to-[#14151D] px-2.5 py-2">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-rose-200/80">Peak</p>
              <p className="num mt-0.5 truncate text-xs font-bold text-white">
                {formatUnits(baseline.peakGridUnits)} → {formatUnits(simulated.peakGridUnits)}u
              </p>
            </div>
            <div className="rounded-xl border border-[#22C55E]/25 bg-gradient-to-br from-[#132A21] via-[#12201C] to-[#101816] px-2.5 py-2">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-emerald-300/80">Reduced</p>
              <p className="num mt-0.5 truncate text-xs font-bold text-[#4ADE80]">
                −{formatUnits(result.peakUnitsReduced)}u
              </p>
            </div>
          </div>

          <div className="relative mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="rounded-2xl border border-white/[0.06] bg-[#1B232B]/90 p-3">
              <p className="eyebrow">Conservative – Optimistic</p>
              <p className="num mt-1 text-[15px] font-medium leading-snug text-ink">
                <span className="whitespace-nowrap">{formatPkr(range.conservative)} –</span>{" "}
                <span className="whitespace-nowrap">
                  {formatPkr(range.optimistic)}
                  <span className="text-[13px] text-muted">/mo</span>
                </span>
              </p>
              <div className="mt-2 flex h-1.5 w-full overflow-hidden rounded-full bg-[#26303A]" aria-hidden>
                <span className="h-full w-[42%] bg-[#22C55E]" />
                <span className="h-full w-[22%] bg-[#FACC15]" />
                <span className="h-full w-[20%] bg-[#F97316]" />
                <span className="h-full w-[16%] bg-[#3B82F6]" />
              </div>
            </div>
            <div className="rounded-2xl border border-white/[0.06] bg-[#1B232B]/90 p-3">
              <p className="eyebrow">Annualized If Pattern Continues</p>
              <p className="num mt-1 text-[15px] font-medium leading-snug text-ink">
                {formatPkr(result.annualizedEnergySavingsLikely)}
                <span className="text-[13px] text-muted">/yr</span>
              </p>
            </div>
          </div>

          {costIncrease > 0 ? (
            <p className="relative mt-3 flex items-center gap-2 rounded-xl border border-[#FB7185]/30 bg-[#E11D48]/15 px-3 py-2 text-[13px] font-medium text-hot-soft">
              <TriangleExclamationPoint className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden />
              These changes add about <span className="num">{formatPkr(costIncrease)}/mo</span> to energy charges.
            </p>
          ) : range.likely === 0 ? (
            <p className="relative mt-3 text-[13px] text-muted">No savings yet. Try moving a heavy load out of the evening peak.</p>
          ) : null}
        </div>
      </TiltPanel>

      {/* Slab status: unit breakdown bar + isometric staircase */}
      <div
        className={`panel p-5 ${
          result.slabDropped ? "!bg-gradient-to-br !from-[#13251D] !via-[#141A20] !to-[#141A20] ring-1 ring-[#22C55E]/35" : ""
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="eyebrow">Slab status</p>
          {result.slabDropped ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#1DB954] px-3 py-1 text-[11px] font-bold uppercase tracking-[0.08em] text-white shadow-[0_4px_14px_rgba(29,185,84,0.35)]">
              <Sparkles className="h-3.5 w-3.5" strokeWidth={2} aria-hidden />
              Slab-drop unlocked
            </span>
          ) : null}
        </div>

        <p className="mt-2 text-[24px] font-semibold leading-tight text-ink">
          <span className="num">{simulated.slabLabel}</span> units slab
        </p>

        {/* Multi-segment horizontal unit composition bar */}
        {mixTotal > 0 ? (
          <div className="mt-3">
            <div className="flex h-2.5 w-full gap-0.5 overflow-hidden rounded-full bg-[#242E38]" aria-hidden>
              {mixSegments.map((seg) => (
                <div
                  key={seg.label}
                  style={{ width: `${(seg.value / mixTotal) * 100}%`, backgroundColor: seg.color }}
                  className="h-full first:rounded-l-full last:rounded-r-full"
                />
              ))}
            </div>
            <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-muted">
              {mixSegments.map((seg) => (
                <span key={seg.label} className="num inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full" style={{ backgroundColor: seg.color }} aria-hidden />
                  {seg.label} {formatDecimal(seg.value)}u
                </span>
              ))}
            </div>
          </div>
        ) : null}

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
            className={`mt-3 flex items-start gap-2 rounded-xl border px-3 py-2 text-[13px] font-medium ${
              unitsToProtected <= 0
                ? "border-[#22C55E]/30 bg-lit-deep text-lit-soft"
                : "border-[#F59E0B]/30 bg-peak-fill text-peak-soft"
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

      {/* Peak snapshot: three readouts in one dark rounded strip */}
      <div className="grid grid-cols-3 divide-x divide-white/[0.06] rounded-2xl border border-white/[0.06] bg-[#141A20] shadow-[0_8px_24px_rgba(0,0,0,0.3)]">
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
            <tr className="eyebrow border-b border-white/[0.08] text-left">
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

      {/* Assumptions: quiet disclosure */}
      <details className="group rounded-2xl border border-white/[0.06] bg-panel px-4 py-3 text-[13px] text-muted shadow-[var(--shadow-panel-low)]">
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
    <tr className={`border-b border-white/[0.06] ${bold ? "font-semibold text-ink" : "text-ink"}`}>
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
