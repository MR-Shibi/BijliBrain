"use client";

import { Gauge, Info, ShieldCheck, Sparkles, TrendingDown, TriangleExclamationPoint } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  LabelList,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  type LabelProps,
  type TooltipContentProps,
} from "recharts";
import { PROTECTED_SLAB_LIMIT } from "@/data/tariffs";
import { formatDecimal, formatPkr, formatUnits } from "@/lib/format";
import type { SimulationResult } from "@/types/bijli";

// Chart palette — validated (lightness, chroma, CVD separation) on white.
// Taxes hue is below 3:1 contrast, so values are also shown in the table view.
const ENERGY_COLOR = "#1d4ed8";
const TAXES_COLOR = "#c084fc";
const GRID_COLOR = "#e7e7e7";
const AXIS_COLOR = "#c2c2c2";
const SURFACE = "#ffffff";

/** Show the protected-threshold note when net units are this close to 200. */
const PROTECTED_NOTE_MAX_UNITS = 260;

interface ChartRow {
  name: string;
  energy: number;
  taxes: number;
  total: number;
}

const SERIES = [
  { key: "energy", label: "Energy Charges (PKR)", color: ENERGY_COLOR },
  { key: "taxes", label: "Taxes & Surcharges (PKR)", color: TAXES_COLOR },
] as const;

function isChartRow(value: unknown): value is ChartRow {
  return (
    typeof value === "object" &&
    value !== null &&
    "name" in value &&
    "energy" in value &&
    "taxes" in value &&
    "total" in value
  );
}

function compactPkr(value: number): string {
  return value >= 1000 ? `${Math.round(value / 1000)}K` : String(value);
}

/** Total above each column, drawn as one unwrapped SVG text line. */
function TotalLabel({ viewBox, value }: LabelProps) {
  if (!viewBox || !("width" in viewBox) || typeof value !== "number") return null;
  const x = Number(viewBox.x ?? 0) + Number(viewBox.width ?? 0) / 2;
  const y = Number(viewBox.y ?? 0) - 8;
  return (
    <text x={x} y={y} textAnchor="middle" fill="#0f172a" fontSize={13} fontWeight={700}>
      {formatPkr(value)}
    </text>
  );
}

function BillTooltip({ active, payload }: TooltipContentProps) {
  const row: unknown = payload?.[0]?.payload;
  if (!active || !isChartRow(row)) return null;
  return (
    <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm shadow-lg">
      <p className="font-bold text-slate-900">{row.name}</p>
      {SERIES.map((s) => (
        <p key={s.key} className="mt-1 flex items-center gap-2 text-slate-700">
          <span className="h-2.5 w-2.5 rounded-sm" style={{ background: s.color }} aria-hidden />
          <span className="flex-1">{s.label}</span>
          <span className="font-semibold tabular-nums text-slate-900">{formatPkr(row[s.key])}</span>
        </p>
      ))}
      <p className="mt-1.5 flex justify-between border-t border-slate-100 pt-1.5 font-bold text-slate-900">
        <span>Total</span>
        <span className="tabular-nums">{formatPkr(row.total)}</span>
      </p>
    </div>
  );
}

interface ResultsDashboardProps {
  result: SimulationResult;
}

export default function ResultsDashboard({ result }: ResultsDashboardProps) {
  const { baseline, simulated, monthlyEnergySavingsRange: range } = result;
  const costIncrease = Math.max(0, simulated.energyCostPkr - baseline.energyCostPkr);

  const chartData: ChartRow[] = [
    {
      name: "Original Bill",
      energy: baseline.energyCostPkr,
      taxes: baseline.taxesPkr,
      total: baseline.totalBillPkr,
    },
    {
      name: "Simulated Bill",
      energy: simulated.energyCostPkr,
      taxes: simulated.taxesPkr,
      total: simulated.totalBillPkr,
    },
  ];

  const unitsToProtected = simulated.netBillableUnits - PROTECTED_SLAB_LIMIT;

  return (
    <section className="space-y-4" aria-labelledby="results-title">
      <h2 id="results-title" className="sr-only">
        Simulation results
      </h2>

      {/* Hero savings strip */}
      <div className="rounded-2xl bg-slate-900 p-5 text-white shadow-sm sm:p-6">
        <p className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-emerald-300">
          <TrendingDown className="h-4 w-4" aria-hidden />
          Likely monthly energy savings
        </p>
        <p className="mt-1 text-5xl font-bold tracking-tight text-emerald-400 sm:text-6xl" aria-live="polite">
          {formatPkr(range.likely)}
          <span className="ml-1 text-2xl font-semibold text-emerald-300/80">/mo</span>
        </p>
        <div className="mt-4 grid grid-cols-2 gap-3">
          <div className="rounded-xl bg-slate-800 p-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Conservative – Optimistic</p>
            <p className="mt-0.5 text-base font-bold leading-snug">
              <span className="whitespace-nowrap">{formatPkr(range.conservative)} –</span>{" "}
              <span className="whitespace-nowrap">
                {formatPkr(range.optimistic)}
                <span className="text-sm font-medium text-slate-400">/mo</span>
              </span>
            </p>
          </div>
          <div className="rounded-xl bg-slate-800 p-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Annualized If Pattern Continues</p>
            <p className="mt-0.5 text-base font-bold leading-snug">
              {formatPkr(result.annualizedEnergySavingsLikely)}
              <span className="text-sm font-medium text-slate-400">/yr</span>
            </p>
          </div>
        </div>
        {costIncrease > 0 ? (
          <p className="mt-3 flex items-center gap-2 rounded-lg bg-rose-500/15 px-3 py-2 text-sm font-semibold text-rose-200">
            <TriangleExclamationPoint className="h-4 w-4 shrink-0" aria-hidden />
            These changes add about {formatPkr(costIncrease)}/mo to energy charges.
          </p>
        ) : range.likely === 0 ? (
          <p className="mt-3 text-sm text-slate-300">
            No savings yet. Try moving a heavy load out of the evening peak.
          </p>
        ) : null}
      </div>

      {/* Slab status banner */}
      <div
        className={`rounded-2xl border p-5 shadow-sm ${
          result.slabDropped ? "border-emerald-300 bg-emerald-50" : "border-slate-200 bg-white"
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-slate-600">
            <Gauge className="h-4 w-4" aria-hidden />
            Slab status
          </p>
          {result.slabDropped ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-600 px-3 py-1 text-xs font-extrabold uppercase tracking-wider text-white shadow-sm">
              <Sparkles className="h-3.5 w-3.5" aria-hidden />
              Slab-drop unlocked
            </span>
          ) : null}
        </div>
        <p className="mt-2 text-2xl font-bold text-slate-900">
          {baseline.slabLabel === simulated.slabLabel ? (
            <>{simulated.slabLabel} units slab</>
          ) : (
            <>
              <span className="text-slate-400 line-through decoration-2">{baseline.slabLabel}</span>
              <span className="mx-2 text-slate-400">→</span>
              {simulated.slabLabel} units slab
            </>
          )}
        </p>
        <p className="mt-1 text-sm text-slate-700">
          Net billable units: <strong className="tabular-nums">{formatUnits(baseline.netBillableUnits)}</strong> →{" "}
          <strong className="tabular-nums">{formatUnits(simulated.netBillableUnits)}</strong>
          {simulated.unitsOverSlab > 0 ? (
            <>
              {" "}
              · <strong className="tabular-nums">{formatUnits(simulated.unitsOverSlab)}</strong> units above the{" "}
              {formatUnits(simulated.slabLimit)}-unit boundary
            </>
          ) : null}
        </p>
        <p className="mt-1 text-sm text-slate-600">{result.slabDropMessage}</p>

        {simulated.netBillableUnits <= PROTECTED_NOTE_MAX_UNITS ? (
          <p
            className={`mt-3 flex items-start gap-2 rounded-lg px-3 py-2 text-sm font-medium ${
              unitsToProtected <= 0 ? "bg-emerald-100 text-emerald-900" : "bg-amber-100 text-amber-900"
            }`}
          >
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            <span>
              <strong>{PROTECTED_SLAB_LIMIT}-Unit Protected Threshold:</strong>{" "}
              {unitsToProtected <= 0
                ? `within the limit (${formatUnits(-unitsToProtected)} units of headroom). Stay here 6 months in a row to keep protected rates.`
                : `${formatUnits(unitsToProtected)} units above. Cut these to qualify for protected rates.`}
            </span>
          </p>
        ) : null}
      </div>

      {/* Peak snapshot */}
      <div className="grid grid-cols-3 gap-3">
        <StatTile
          label="Evening peak units"
          value={`${formatUnits(baseline.peakGridUnits)} → ${formatUnits(simulated.peakGridUnits)}`}
          tone="peak"
        />
        <StatTile label="Peak units reduced" value={formatUnits(result.peakUnitsReduced)} tone="good" />
        <StatTile
          label="Battery / solar kWh"
          value={`${formatDecimal(simulated.batteryPeakOffsetKwh)} / ${formatDecimal(simulated.solarSelfConsumedAddedKwh)}`}
          tone="neutral"
        />
      </div>

      {/* Before vs After chart */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h3 className="text-base font-bold text-slate-900">Original vs Simulated Bill</h3>
        <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-slate-700" aria-label="Chart legend">
          {SERIES.map((s) => (
            <li key={s.key} className="flex items-center gap-1.5">
              <span className="h-3 w-3 rounded-sm" style={{ background: s.color }} aria-hidden />
              {s.label}
            </li>
          ))}
        </ul>

        <div className="mt-3 h-72 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartData} margin={{ top: 28, right: 8, bottom: 0, left: 0 }}>
              <CartesianGrid vertical={false} stroke={GRID_COLOR} strokeWidth={1} />
              <XAxis
                dataKey="name"
                tickLine={false}
                axisLine={{ stroke: AXIS_COLOR }}
                tick={{ fill: "#334155", fontSize: 13, fontWeight: 600 }}
              />
              <YAxis
                tickFormatter={compactPkr}
                tickLine={false}
                axisLine={false}
                width={44}
                tick={{ fill: "#475569", fontSize: 12 }}
              />
              <Tooltip cursor={{ fill: "#f1f5f9" }} content={BillTooltip} />
              <Bar
                dataKey="energy"
                name="Energy Charges (PKR)"
                stackId="bill"
                fill={ENERGY_COLOR}
                stroke={SURFACE}
                strokeWidth={2}
                barSize={24}
                isAnimationActive={false}
              />
              <Bar
                dataKey="taxes"
                name="Taxes & Surcharges (PKR)"
                stackId="bill"
                fill={TAXES_COLOR}
                stroke={SURFACE}
                strokeWidth={2}
                barSize={24}
                radius={[4, 4, 0, 0]}
                isAnimationActive={false}
              >
                <LabelList dataKey="total" content={TotalLabel} />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>

        <p className="mt-3 text-sm text-slate-600">
          Estimated energy savings: {formatPkr(range.likely)}; final-bill impact may differ due to taxes, surcharges, and
          fuel/quarterly adjustments.
        </p>

        <table className="mt-4 w-full text-sm">
          <caption className="sr-only">Original vs simulated bill, in PKR</caption>
          <thead>
            <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500">
              <th scope="col" className="py-1.5 font-semibold">
                PKR
              </th>
              <th scope="col" className="py-1.5 text-right font-semibold">
                Original
              </th>
              <th scope="col" className="py-1.5 text-right font-semibold">
                Simulated
              </th>
              <th scope="col" className="py-1.5 text-right font-semibold">
                Change
              </th>
            </tr>
          </thead>
          <tbody className="tabular-nums text-slate-800">
            <TableRow label="Energy charges" before={baseline.energyCostPkr} after={simulated.energyCostPkr} />
            <TableRow label="Taxes & surcharges" before={baseline.taxesPkr} after={simulated.taxesPkr} />
            <TableRow label="Total" before={baseline.totalBillPkr} after={simulated.totalBillPkr} bold />
          </tbody>
        </table>
      </div>

      <details className="rounded-2xl border border-slate-200 bg-white p-4 text-sm text-slate-700 shadow-sm">
        <summary className="flex cursor-pointer items-center gap-2 font-semibold text-slate-900">
          <Info className="h-4 w-4 text-slate-500" aria-hidden />
          Assumptions behind these numbers
        </summary>
        <p className="mt-2 leading-relaxed">{result.assumptionsSummary}</p>
      </details>
    </section>
  );
}

function StatTile({ label, value, tone }: { label: string; value: string; tone: "peak" | "good" | "neutral" }) {
  const toneClass = {
    peak: "border-amber-300 bg-amber-50",
    good: "border-emerald-300 bg-emerald-50",
    neutral: "border-slate-200 bg-white",
  }[tone];
  return (
    <div className={`rounded-xl border p-3 ${toneClass}`}>
      <p className="text-[11px] font-semibold uppercase leading-tight tracking-wide text-slate-600">{label}</p>
      <p className="mt-1 text-lg font-bold text-slate-900">{value}</p>
    </div>
  );
}

function TableRow({ label, before, after, bold = false }: { label: string; before: number; after: number; bold?: boolean }) {
  const diff = after - before;
  return (
    <tr className={`border-b border-slate-100 ${bold ? "font-bold" : ""}`}>
      <th scope="row" className="py-1.5 text-left font-medium">
        {label}
      </th>
      <td className="py-1.5 text-right">{formatPkr(before)}</td>
      <td className="py-1.5 text-right">{formatPkr(after)}</td>
      <td className={`py-1.5 text-right ${diff < 0 ? "text-emerald-700" : diff > 0 ? "text-rose-700" : "text-slate-500"}`}>
        {diff === 0 ? "—" : `${diff < 0 ? "−" : "+"}${formatPkr(Math.abs(diff))}`}
      </td>
    </tr>
  );
}
