"use client";

import { Check, CheckCheck, ClipboardCopy, ListChecks, Send } from "lucide-react";
import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import SegmentedControl, { type SegmentOption } from "@/components/ui/SegmentedControl";
import type { ActionPlan } from "@/types/bijli";

type MessageLanguage = "roman_urdu" | "english";

const LANGUAGE_OPTIONS: readonly SegmentOption<MessageLanguage>[] = [
  { value: "roman_urdu", label: "Roman Urdu (Family Group)", shortLabel: "Roman Urdu" },
  { value: "english", label: "English" },
];

const COPIED_RESET_MS = 2000;
/** Static so server and client render the same preview. */
const PREVIEW_TIME = "5:42 PM";

/** Chat wallpaper: sparse line doodles at 4% opacity. */
const WALLPAPER =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='96' height='96' fill='none' stroke='%23ffffff' stroke-opacity='0.04' stroke-width='1.5' stroke-linecap='round'%3E%3Ccircle cx='16' cy='18' r='6'/%3E%3Cpath d='M58 10l8 8M66 10l-8 8'/%3E%3Cpath d='M34 52h14M41 45v14'/%3E%3Cpath d='M70 60c4-6 12-6 16 0'/%3E%3Cpath d='M8 76l6-10 6 10z'/%3E%3Crect x='50' y='74' width='10' height='10' rx='2'/%3E%3C/svg%3E\")";

/** Render WhatsApp-style *bold* and _italic_ markers for the preview. */
function renderWhatsAppLine(line: string): ReactNode {
  const parts = line.split(/(\*[^*\n]+\*|_[^_\n]+_)/g);
  return parts.map((part, i) => {
    if (part.length > 2 && part.startsWith("*") && part.endsWith("*")) {
      return <strong key={i}>{part.slice(1, -1)}</strong>;
    }
    if (part.length > 2 && part.startsWith("_") && part.endsWith("_")) {
      return <em key={i}>{part.slice(1, -1)}</em>;
    }
    return <Fragment key={i}>{part}</Fragment>;
  });
}

/** Clipboard API first; textarea fallback for non-secure origins (e.g. LAN IP on a projector laptop). */
async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to the legacy path
  }
  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  document.body.appendChild(textarea);
  textarea.select();
  let ok = false;
  try {
    ok = document.execCommand("copy");
  } finally {
    document.body.removeChild(textarea);
  }
  return ok;
}

interface WhatsAppActionCardProps {
  plan: ActionPlan;
}

export default function WhatsAppActionCard({ plan }: WhatsAppActionCardProps) {
  const [language, setLanguage] = useState<MessageLanguage>("roman_urdu");
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");
  const resetTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (resetTimer.current) clearTimeout(resetTimer.current);
    },
    [],
  );

  const message = language === "roman_urdu" ? plan.romanUrduMessage : plan.englishMessage;

  const handleCopy = async () => {
    const ok = await copyText(message);
    setCopyState(ok ? "copied" : "failed");
    if (resetTimer.current) clearTimeout(resetTimer.current);
    resetTimer.current = setTimeout(() => setCopyState("idle"), COPIED_RESET_MS);
  };

  return (
    <section className="panel p-5" aria-labelledby="whatsapp-card-title">
      <div className="flex items-center gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#1C242C] text-[#22C55E] ring-1 ring-white/[0.07]">
          <ListChecks className="h-4 w-4" strokeWidth={1.75} aria-hidden />
        </span>
        <h2 id="whatsapp-card-title" className="text-[18px] font-semibold text-ink">
          Bijli Bachat Daily Routine
        </h2>
      </div>

      <ol className="mt-4 space-y-2">
        {plan.tips.map((tip, i) => (
          <li
            key={tip}
            className="flex items-start gap-3 rounded-2xl border border-white/[0.04] bg-[#1A222A] px-3.5 py-2.5 text-[13px] text-ink"
          >
            <span className="num flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#1DB954]/15 text-[11px] font-bold text-[#4ADE80] ring-1 ring-[#22C55E]/30">
              {String(i + 1).padStart(2, "0")}
            </span>
            <span className="pt-0.5 leading-snug">{tip}</span>
          </li>
        ))}
      </ol>

      {/* Full-width size container: the toggle shows "Roman Urdu" on very narrow cards. */}
      <div className="@container mt-5 border-t border-hairline pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="eyebrow">WhatsApp Family Card</p>
          <SegmentedControl ariaLabel="Message language" options={LANGUAGE_OPTIONS} value={language} onValueChange={setLanguage} />
        </div>
      </div>

      {/* Chat preview, recessed into the panel */}
      <div
        className="quiet-scroll mt-3 max-h-80 overflow-y-auto rounded-2xl border border-white/[0.06] bg-wa-canvas px-3 py-3 shadow-[var(--shadow-well)]"
        style={{ backgroundImage: WALLPAPER }}
      >
        <div className="relative ml-auto w-[94%] rounded-xl rounded-tr-none bg-wa-bubble px-3.5 pb-5 pt-2.5 text-[13px] leading-relaxed text-[#e9edef] shadow-[0_1px_1px_rgba(0,0,0,0.4)]">
          {/* bubble tail */}
          <svg aria-hidden viewBox="0 0 8 13" className="absolute -right-2 top-0 h-[13px] w-2">
            <path d="M0 0h8L0 13z" fill="#005c4b" />
          </svg>
          <div className="whitespace-pre-wrap break-words" aria-label="WhatsApp message preview">
            {message.split("\n").map((line, i) => (
              <Fragment key={i}>
                {renderWhatsAppLine(line)}
                {"\n"}
              </Fragment>
            ))}
          </div>
          <span className="num absolute bottom-1 right-2.5 flex items-center gap-1 text-[11px] text-[#e9edef]/70">
            {PREVIEW_TIME}
            <CheckCheck className="h-3.5 w-3.5 text-[#53bdeb]" strokeWidth={1.5} aria-hidden />
          </span>
        </div>
      </div>

      <div className="mt-3.5 flex flex-wrap gap-2.5">
        <button type="button" onClick={handleCopy} className={`btn flex-1 ${copyState === "failed" ? "!bg-hot-fill !text-hot-soft" : "btn-lit"}`}>
          {copyState === "copied" ? (
            <>
              <Check className="h-4 w-4" strokeWidth={1.75} aria-hidden /> Copied!
            </>
          ) : copyState === "failed" ? (
            <>Copy failed: select the text above</>
          ) : (
            <>
              <ClipboardCopy className="h-4 w-4" strokeWidth={1.75} aria-hidden /> Copy WhatsApp Plan
            </>
          )}
        </button>
        <a href={`https://wa.me/?text=${encodeURIComponent(message)}`} target="_blank" rel="noopener noreferrer" className="btn btn-outline-lit">
          <Send className="h-4 w-4" strokeWidth={1.75} aria-hidden /> Open WhatsApp
        </a>
      </div>
      <p className="sr-only" aria-live="polite">
        {copyState === "copied" ? "Message copied to clipboard" : ""}
      </p>
    </section>
  );
}
