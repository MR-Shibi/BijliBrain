"use client";

import { useState } from "react";
import { shade } from "@/lib/color";
import { formatPkr } from "@/lib/format";

export interface BillColumn {
  name: string;
  energy: number;
  taxes: number;
  total: number;
}

export const ENERGY_COLOR = "#3b82f6";
export const TAXES_COLOR = "#c084fc";

const VIEW_W = 440;
const VIEW_H = 288;
const PLOT = { left: 50, right: 428, top: 40, bottom: 246 };
const BAR_W = 58;
const DX = 11; // extrusion to the right
const DY = -8; // extrusion upward
const SEGMENT_GAP = 2;

/** Round axis ceiling with 4 clean steps (1, 2 or 5 × 10^n). */
function axis(maxValue: number): { step: number; ticks: number[] } {
  const rough = Math.max(1, maxValue) / 4;
  const pow = 10 ** Math.floor(Math.log10(rough));
  const step = ([1, 2, 5, 10].find((m) => m * pow >= rough) ?? 10) * pow;
  const count = Math.ceil(Math.max(1, maxValue) / step);
  return { step, ticks: Array.from({ length: count + 1 }, (_, i) => i * step) };
}

function compact(value: number): string {
  if (value >= 1000) {
    const k = value / 1000;
    return `${Number.isInteger(k) ? k : k.toFixed(1)}K`;
  }
  return String(value);
}

interface SegmentProps {
  x: number;
  yTop: number;
  yBottom: number;
  color: string;
  capped: boolean;
  hatched?: boolean;
}

/** One extruded block: front face, a slim darker right side, and (on the top block) a lighter cap. */
function Segment({ x, yTop, yBottom, color, capped, hatched = false }: SegmentProps) {
  if (yBottom - yTop <= 0) return null;
  return (
    <g>
      <polygon
        points={`${x + BAR_W},${yTop} ${x + BAR_W + DX},${yTop + DY} ${x + BAR_W + DX},${yBottom + DY} ${x + BAR_W},${yBottom}`}
        fill={shade(color, -0.42)}
      />
      <rect x={x} y={yTop} width={BAR_W} height={yBottom - yTop} fill={color} />
      {hatched ? <rect x={x} y={yTop} width={BAR_W} height={yBottom - yTop} fill="url(#taxes-hatch)" /> : null}
      {capped ? (
        <polygon
          points={`${x},${yTop} ${x + DX},${yTop + DY} ${x + BAR_W + DX},${yTop + DY} ${x + BAR_W},${yTop}`}
          fill={shade(color, 0.28)}
        />
      ) : null}
      {/* lit left edge */}
      <line x1={x + 0.5} y1={yTop} x2={x + 0.5} y2={yBottom} stroke="rgba(255,255,255,0.18)" />
    </g>
  );
}

interface ExtrudedBillChartProps {
  columns: readonly BillColumn[];
}

/** Stacked before/after bars drawn as extruded slabs in a recessed plot well. */
export default function ExtrudedBillChart({ columns }: ExtrudedBillChartProps) {
  const [active, setActive] = useState<number | null>(null);
  const { ticks } = axis(Math.max(...columns.map((c) => c.total)));
  const ceiling = ticks[ticks.length - 1];
  const y = (value: number) => PLOT.bottom - (value / ceiling) * (PLOT.bottom - PLOT.top);
  const slot = (PLOT.right - PLOT.left) / columns.length;
  const activeColumn = active === null ? null : columns[active];

  return (
    <div className="well relative h-72 w-full p-1">
      <svg viewBox={`0 0 ${VIEW_W} ${VIEW_H}`} className="h-full w-full" role="group" aria-label="Original versus simulated bill, stacked by energy charges and taxes">
        <defs>
          <pattern id="taxes-hatch" width={6} height={6} patternUnits="userSpaceOnUse" patternTransform="rotate(135)">
            <line x1={0} y1={0} x2={0} y2={6} stroke="rgba(15,23,42,0.5)" strokeWidth={2} />
          </pattern>
        </defs>

        {ticks.map((t) => (
          <g key={t}>
            <line x1={PLOT.left} y1={y(t) + 0.5} x2={PLOT.right} y2={y(t) + 0.5} stroke={t === 0 ? "#2e3945" : "#1c242c"} />
            <text x={PLOT.left - 8} y={y(t) + 4} textAnchor="end" fontSize={11} fontFamily="var(--font-mono)" fill="#8e9aa6">
              {compact(t)}
            </text>
          </g>
        ))}

        {columns.map((col, i) => {
          const x = PLOT.left + slot * i + (slot - BAR_W - DX) / 2;
          const energyTop = y(col.energy);
          const hasTaxes = col.taxes > 0;
          const taxesBottom = energyTop - SEGMENT_GAP;
          const taxesTop = y(col.total);
          const columnTop = hasTaxes ? taxesTop : energyTop;
          const isActive = active === i;

          return (
            <g key={col.name} opacity={active === null || isActive ? 1 : 0.55} style={{ transition: "opacity 180ms cubic-bezier(.2,.8,.2,1)" }}>
              {/* contact shadow on the floor, falling down-right */}
              <polygon
                points={`${x + 3},${PLOT.bottom} ${x + BAR_W + DX + 6},${PLOT.bottom} ${x + BAR_W + DX + 10},${PLOT.bottom + 4} ${x + 8},${PLOT.bottom + 4}`}
                fill="rgba(0,0,0,0.45)"
              />
              <Segment x={x} yTop={energyTop} yBottom={PLOT.bottom} color={ENERGY_COLOR} capped={!hasTaxes} />
              {hasTaxes ? <Segment x={x} yTop={taxesTop} yBottom={taxesBottom} color={TAXES_COLOR} capped hatched /> : null}

              <text
                x={x + (BAR_W + DX) / 2}
                y={columnTop + DY - 9}
                textAnchor="middle"
                fontSize={13}
                fontWeight={600}
                fontFamily="var(--font-mono)"
                fill="#f8fafc"
              >
                {formatPkr(col.total)}
              </text>
              <text x={x + (BAR_W + DX) / 2} y={PLOT.bottom + 24} textAnchor="middle" fontSize={13} fontWeight={600} fill="#f8fafc">
                {col.name}
              </text>

              {/* hover / focus target, larger than the mark */}
              <rect
                x={PLOT.left + slot * i}
                y={PLOT.top - 30}
                width={slot}
                height={PLOT.bottom - PLOT.top + 60}
                fill="transparent"
                tabIndex={0}
                role="img"
                aria-label={`${col.name}: energy charges ${formatPkr(col.energy)}, taxes and surcharges ${formatPkr(col.taxes)}, total ${formatPkr(col.total)}`}
                onMouseEnter={() => setActive(i)}
                onMouseLeave={() => setActive(null)}
                onFocus={() => setActive(i)}
                onBlur={() => setActive(null)}
                style={{ outlineOffset: -2 }}
              />
            </g>
          );
        })}
      </svg>

      {activeColumn && active !== null ? (
        <div
          className="pointer-events-none absolute top-3 z-10 w-56 -translate-x-1/2 rounded-2xl border border-white/10 bg-[#0F1419]/95 p-3 text-[13px] shadow-2xl backdrop-blur-md"
          style={{ left: `${((PLOT.left + slot * (active + 0.5)) / VIEW_W) * 100}%` }}
        >
          <p className="font-semibold text-ink">{activeColumn.name}</p>
          <p className="mt-1.5 flex items-center gap-2 text-muted">
            <span className="h-2.5 w-2.5 rounded-[2px]" style={{ background: ENERGY_COLOR }} aria-hidden />
            <span className="flex-1">Energy</span>
            <span className="num text-ink">{formatPkr(activeColumn.energy)}</span>
          </p>
          <p className="mt-1 flex items-center gap-2 text-muted">
            <span className="h-2.5 w-2.5 rounded-[2px]" style={{ background: TAXES_COLOR }} aria-hidden />
            <span className="flex-1">Taxes</span>
            <span className="num text-ink">{formatPkr(activeColumn.taxes)}</span>
          </p>
          <p className="mt-1.5 flex justify-between border-t border-hairline pt-1.5 font-semibold text-ink">
            <span>Total</span>
            <span className="num">{formatPkr(activeColumn.total)}</span>
          </p>
        </div>
      ) : null}
    </div>
  );
}
