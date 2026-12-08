"use client";

import { useRef, type PointerEvent, type ReactNode } from "react";

const MAX_TILT_DEG = 3;
const TILT_QUERY = "(min-width: 1024px) and (hover: hover) and (prefers-reduced-motion: no-preference)";

interface TiltPanelProps {
  children: ReactNode;
  className?: string;
}

/** Very slight perspective tilt that follows the cursor. Desktop only; off for reduced motion. */
export default function TiltPanel({ children, className = "" }: TiltPanelProps) {
  const ref = useRef<HTMLDivElement>(null);

  const onMove = (e: PointerEvent<HTMLDivElement>) => {
    const el = ref.current;
    if (!el || e.pointerType !== "mouse" || !window.matchMedia(TILT_QUERY).matches) return;
    const rect = el.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width - 0.5;
    const py = (e.clientY - rect.top) / rect.height - 0.5;
    el.style.transform = `perspective(1100px) rotateX(${(-py * 2 * MAX_TILT_DEG).toFixed(2)}deg) rotateY(${(px * 2 * MAX_TILT_DEG).toFixed(2)}deg)`;
  };

  const onLeave = () => {
    if (ref.current) ref.current.style.transform = "";
  };

  return (
    <div
      ref={ref}
      data-tilt
      onPointerMove={onMove}
      onPointerLeave={onLeave}
      className={`transition-transform duration-200 ease-machine will-change-transform ${className}`}
    >
      {children}
    </div>
  );
}
