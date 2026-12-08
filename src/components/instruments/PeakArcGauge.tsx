import { formatTime12h } from "@/lib/format";
import type { PeakWindowConfig } from "@/types/bijli";

/** Daytime solar band shown on the dial (matches the routine tips). */
const SOLAR_START_H = 11;
const SOLAR_END_H = 15;

const W = 132;
const H = 80;
const CX = 66;
const CY = 60;
const R = 48;

function hoursOf(hhmm: string): number {
  const [h, m = "0"] = hhmm.split(":");
  const value = Number(h) + Number(m) / 60;
  return Number.isFinite(value) ? value : 0;
}

/** 24 hours mapped left → right over the top of a half dial. */
function point(hour: number, radius: number): [number, number] {
  const theta = Math.PI - (hour / 24) * Math.PI;
  return [CX + radius * Math.cos(theta), CY - radius * Math.sin(theta)];
}

function arc(from: number, to: number, radius = R): string {
  const [x1, y1] = point(from, radius);
  const [x2, y2] = point(to, radius);
  return `M ${x1.toFixed(2)} ${y1.toFixed(2)} A ${radius} ${radius} 0 0 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`;
}

/** Bands for a window that may wrap past midnight. */
function bands(start: number, end: number): [number, number][] {
  if (end > start) return [[start, end]];
  if (end === start) return [];
  return [
    [start, 24],
    [0, end],
  ];
}

interface PeakArcGaugeProps {
  window: PeakWindowConfig;
  className?: string;
}

/** 24-hour arc: solar daytime band in emerald, active peak band in amber. */
export default function PeakArcGauge({ window: peak, className = "" }: PeakArcGaugeProps) {
  const start = hoursOf(peak.start);
  const end = hoursOf(peak.end);
  const label = `24-hour dial. Solar daytime ${formatTime12h(`${SOLAR_START_H}:00`)} to ${formatTime12h(`${SOLAR_END_H}:00`)}. Active peak ${formatTime12h(peak.start)} to ${formatTime12h(peak.end)}.`;

  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label} className={className}>
      {/* recessed track: dark channel with a lit lower lip */}
      <path d={arc(0, 24)} fill="none" stroke="#1e293b" strokeWidth={11} strokeLinecap="round" />
      <path d={arc(0, 24)} fill="none" stroke="#070b14" strokeWidth={9} strokeLinecap="round" />

      <path d={arc(SOLAR_START_H, SOLAR_END_H)} fill="none" stroke="#10b981" strokeWidth={7} />
      {bands(start, end).map(([a, b]) => (
        <path key={`${a}-${b}`} d={arc(a, b)} fill="none" stroke="#f59e0b" strokeWidth={7} />
      ))}

      {/* 6-hour ticks */}
      {[0, 6, 12, 18, 24].map((h) => {
        const [x1, y1] = point(h, R - 9);
        const [x2, y2] = point(h, R - 13);
        return <line key={h} x1={x1} y1={y1} x2={x2} y2={y2} stroke="#475569" strokeWidth={1} />;
      })}

      <g fill="#94a3b8" fontSize={11} fontFamily="var(--font-mono)" textAnchor="middle">
        <text x={CX} y={CY - R + 28}>
          12p
        </text>
        <text x={CX - R} y={H - 4}>
          12a
        </text>
        <text x={CX + R} y={H - 4}>
          12a
        </text>
      </g>
    </svg>
  );
}
