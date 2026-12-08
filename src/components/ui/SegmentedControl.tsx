"use client";

import type { LucideIcon } from "lucide-react";
import { useLayoutEffect, useRef } from "react";

export type SegmentTone = "neutral" | "lit" | "hot";

export interface SegmentOption<T extends string> {
  value: T;
  label: string;
  icon?: LucideIcon;
  /** Colour of the thumb when this option is selected. */
  tone?: SegmentTone;
  /** Text colour class while this option is not selected (e.g. amber for a warning choice). */
  idleClassName?: string;
  /**
   * Shown instead of `label` when the nearest `@container` ancestor is narrower than 16rem;
   * `label` stays the accessible name. Requires an `@container` ancestor.
   */
  shortLabel?: string;
}

interface SegmentedControlProps<T extends string> {
  ariaLabel: string;
  options: readonly SegmentOption<T>[];
  value: T;
  onValueChange: (value: T) => void;
  fullWidth?: boolean;
  /** Tighter padding; icons only show when the control is wide enough. Needs an `@container` ancestor. */
  dense?: boolean;
}

const SELECTED_TEXT: Record<SegmentTone, string> = {
  neutral: "!text-white",
  lit: "!text-white",
  hot: "!text-white",
};

/** Recessed track with a raised thumb that slides to the selected option. */
export default function SegmentedControl<T extends string>({
  ariaLabel,
  options,
  value,
  onValueChange,
  fullWidth = false,
  dense = false,
}: SegmentedControlProps<T>) {
  const trackRef = useRef<HTMLDivElement>(null);
  const thumbRef = useRef<HTMLSpanElement>(null);
  const selected = options.find((o) => o.value === value);

  // Position the thumb from the selected button's real box (labels differ in width).
  useLayoutEffect(() => {
    const track = trackRef.current;
    const thumb = thumbRef.current;
    if (!track || !thumb) return;

    const place = () => {
      const active = track.querySelector<HTMLElement>('[aria-checked="true"]');
      if (!active) return;
      thumb.style.width = `${active.offsetWidth}px`;
      thumb.style.transform = `translateX(${active.offsetLeft}px)`;
      thumb.dataset.ready = "true";
    };
    place();

    // Watch the buttons too: a container query can swap a label (and a button's width)
    // without the full-width track itself changing size.
    const observer = new ResizeObserver(place);
    observer.observe(track);
    track.querySelectorAll<HTMLElement>('[role="radio"]').forEach((button) => observer.observe(button));
    return () => observer.disconnect();
  }, [value, options]);

  return (
    <div ref={trackRef} role="radiogroup" aria-label={ariaLabel} className={`seg ${fullWidth ? "flex w-full" : ""}`}>
      <span ref={thumbRef} aria-hidden className="seg-thumb" data-tone={selected?.tone ?? "neutral"} />
      {options.map((opt) => {
        const isSelected = opt.value === value;
        const Icon = opt.icon;
        const useShort = opt.shortLabel !== undefined;
        return (
          <button
            key={opt.value}
            type="button"
            role="radio"
            aria-checked={isSelected}
            aria-label={useShort ? opt.label : undefined}
            onClick={() => onValueChange(opt.value)}
            className={`seg-btn ${dense ? "!px-1.5" : ""} ${isSelected ? SELECTED_TEXT[opt.tone ?? "neutral"] : (opt.idleClassName ?? "")}`}
          >
            {Icon ? <Icon className={`h-3.5 w-3.5 shrink-0 ${dense ? "hidden @[21rem]:block" : ""}`} strokeWidth={1.5} aria-hidden /> : null}
            {useShort ? (
              <>
                <span className="@[16rem]:hidden">{opt.shortLabel}</span>
                <span className="hidden @[16rem]:inline">{opt.label}</span>
              </>
            ) : (
              opt.label
            )}
          </button>
        );
      })}
    </div>
  );
}
