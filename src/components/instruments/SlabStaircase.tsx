import { DOMESTIC_SLABS } from "@/data/tariffs";

const PITCH = 47;
const COL_W = 37;
const DX = 8; // extrusion to the right
const DY = -6; // extrusion upward
const BASE_Y = 142;
const LEFT = 8;
const SUNK_H = 7;
const VIEW_W = LEFT + PITCH * DOMESTIC_SLABS.length + DX + 4;
const VIEW_H = 172;

const stepHeight = (i: number) => 14 + i * 13;

function slabIndex(units: number): number {
  const u = Math.max(0, Math.round(units));
  const idx = DOMESTIC_SLABS.findIndex((s) => s.maxUnits === null || u <= s.maxUnits);
  return idx === -1 ? DOMESTIC_SLABS.length - 1 : idx;
}

type StepState = "below" | "current" | "current-lit" | "dropped" | "above";

/** Faces lit from the top-left: cap lightest, front mid, right side darkest. */
const FACES: Record<StepState, { top: string; front: string; side: string }> = {
  below: { top: "#323f4d", front: "#222c36", side: "#171f26" },
  current: { top: "#e2e8f0", front: "#4b5866", side: "#2d3742" },
  "current-lit": { top: "#4ade80", front: "#1db954", side: "#12803a" },
  dropped: { top: "#1e2730", front: "#161d24", side: "#10151a" },
  above: { top: "#1b232b", front: "#141a20", side: "#0e1318" },
};

interface SlabStaircaseProps {
  baselineUnits: number;
  simulatedUnits: number;
  className?: string;
}

/** Isometric staircase of tariff slabs. Slabs the household dropped out of are drawn lowered. */
export default function SlabStaircase({ baselineUnits, simulatedUnits, className = "" }: SlabStaircaseProps) {
  const baseIdx = slabIndex(baselineUnits);
  const simIdx = slabIndex(simulatedUnits);
  const dropped = simIdx < baseIdx;

  const label = dropped
    ? `Slab staircase: dropped from the ${DOMESTIC_SLABS[baseIdx].label} slab to the ${DOMESTIC_SLABS[simIdx].label} slab.`
    : `Slab staircase: currently on the ${DOMESTIC_SLABS[simIdx].label} slab.`;

  return (
    <svg viewBox={`0 0 ${VIEW_W} ${VIEW_H}`} role="img" aria-label={label} className={className}>
      {/* floor line */}
      <line x1={0} y1={BASE_Y + 0.5} x2={VIEW_W} y2={BASE_Y + 0.5} stroke="#242e38" />

      {DOMESTIC_SLABS.map((slab, i) => {
        const x = LEFT + i * PITCH;
        const full = stepHeight(i);
        const isDropped = dropped && i > simIdx && i <= baseIdx;
        const state: StepState =
          i === simIdx ? (dropped ? "current-lit" : "current") : isDropped ? "dropped" : i < simIdx ? "below" : "above";
        const h = isDropped ? SUNK_H : full;
        const top = BASE_Y - h;
        const f = FACES[state];

        return (
          <g key={slab.label}>
            {isDropped ? (
              // Ghost of where this slab stood before the drop.
              <path
                d={`M ${x} ${BASE_Y - SUNK_H} V ${BASE_Y - full} H ${x + COL_W} V ${BASE_Y - SUNK_H}`}
                fill="none"
                stroke="#4b5866"
                strokeWidth={1}
                strokeDasharray="3 3"
              />
            ) : null}

            {/* right side face */}
            <polygon
              points={`${x + COL_W},${top} ${x + COL_W + DX},${top + DY} ${x + COL_W + DX},${BASE_Y + DY} ${x + COL_W},${BASE_Y}`}
              fill={f.side}
            />
            {/* front face */}
            <rect x={x} y={top} width={COL_W} height={h} fill={f.front} />
            {/* top cap */}
            <polygon points={`${x},${top} ${x + DX},${top + DY} ${x + COL_W + DX},${top + DY} ${x + COL_W},${top}`} fill={f.top} />
            {/* top-left edge highlight */}
            <line x1={x} y1={top + 0.5} x2={x + COL_W} y2={top + 0.5} stroke="rgba(255,255,255,0.14)" />

            {i === simIdx ? (
              <text
                x={x + (COL_W + DX) / 2}
                y={top + DY - 7}
                textAnchor="middle"
                fontSize={11}
                fontWeight={600}
                letterSpacing="0.08em"
                fill={dropped ? "#4ade80" : "#f8fafc"}
              >
                NOW
              </text>
            ) : null}
            {dropped && i === baseIdx ? (
              <text
                x={x + COL_W / 2}
                y={BASE_Y - full - 7}
                textAnchor="middle"
                fontSize={11}
                fontWeight={600}
                letterSpacing="0.08em"
                fill="#94a3b8"
              >
                WAS
              </text>
            ) : null}

            <text
              x={x + COL_W / 2}
              y={BASE_Y + 17}
              textAnchor="middle"
              fontSize={11}
              fontFamily="var(--font-mono)"
              fill={i === simIdx ? "#f8fafc" : "#94a3b8"}
            >
              {slab.maxUnits === null ? "700+" : slab.maxUnits}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
