"use client";

import { Bot, Check, MessageSquareText, Minimize2, RotateCcw, Send } from "lucide-react";
import { Fragment, useEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type SubmitEventHandler } from "react";
import { INTAKE_STEP_LABEL, INTAKE_STEP_ORDER, intakeStepNumber } from "@/lib/intakeSteps";
import type { BillIntakeMessage, IntakeBotState, IntakeQuickReply, IntakeStep } from "@/types/bijli";

interface BillIntakeBotProps {
  /** null → the intake has not been started yet. */
  state: IntakeBotState | null;
  /** false → collapsed launcher. */
  open: boolean;
  /** Start (or resume) the intake. */
  onStart: () => void;
  /** A typed reply or a quick-reply value. */
  onSend: (text: string) => void;
  /** "Restart Intake Questions". */
  onRestart: () => void;
  /** Collapse the panel. */
  onMinimize: () => void;
}

type ButtonClick = ReactMouseEvent<HTMLButtonElement>;

/** Where focus should land once the panel opens or collapses (the control that was used unmounts). */
type PendingFocus = "input" | "launcher" | null;

const TOTAL_STEPS = INTAKE_STEP_ORDER.length;
const EXAMPLE_COMMANDS = ["add fridge", "remove geyser", "battery 90%"] as const;
const MAX_REPLY_LENGTH = 300;
const APPLIED_SEPARATOR = " · ";
const HINT_ID = "intake-bot-hint";

/** Enter / Space activation reports `detail === 0`; mouse and touch clicks report 1+. */
function isKeyboardClick(event: ButtonClick): boolean {
  return event.detail === 0;
}

/** Index of the newest bot message, or -1. Only that message shows quick replies. */
function findLastBotIndex(messages: readonly BillIntakeMessage[]): number {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    if (messages[i].role === "bot") return i;
  }
  return -1;
}

/** "Added Fridge / Freezer · Removed Electric Geyser" → one line per change. */
function splitAppliedSummary(summary: string): string[] {
  return summary
    .split(APPLIED_SEPARATOR)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

export default function BillIntakeBot({ state, open, onStart, onSend, onRestart, onMinimize }: BillIntakeBotProps) {
  const [draft, setDraft] = useState("");
  const logRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const launcherRef = useRef<HTMLButtonElement>(null);
  const pendingFocusRef = useRef<PendingFocus>(null);

  const expanded = state !== null && open;
  const messageCount = state?.messages.length ?? 0;
  const lastMessageId = state && messageCount > 0 ? state.messages[messageCount - 1].id : null;

  // Keep the newest message in view (also after re-opening, when the log mounts scrolled to the top).
  useEffect(() => {
    if (!expanded) return;
    const log = logRef.current;
    if (log) log.scrollTop = log.scrollHeight;
  }, [expanded, messageCount, lastMessageId]);

  useEffect(() => {
    const target = pendingFocusRef.current;
    pendingFocusRef.current = null;
    if (target === "input" && expanded) inputRef.current?.focus();
    else if (target === "launcher" && !expanded) launcherRef.current?.focus();
  }, [expanded]);

  // Keyboard users land in the composer; on touch, skip it so the on-screen keyboard
  // does not cover the quick replies.
  const handleLauncherClick = (event: ButtonClick) => {
    pendingFocusRef.current = isKeyboardClick(event) ? "input" : null;
    onStart();
  };

  const handleMinimize = () => {
    pendingFocusRef.current = "launcher";
    onMinimize();
  };

  // The tapped chip is replaced by the bot's next message; keep keyboard users in the composer.
  const handleQuickReply = (reply: IntakeQuickReply, event: ButtonClick) => {
    onSend(reply.value);
    if (isKeyboardClick(event)) inputRef.current?.focus();
  };

  const handleSubmit: SubmitEventHandler<HTMLFormElement> = (event) => {
    event.preventDefault();
    const text = draft.trim();
    if (text.length === 0) return;
    onSend(text);
    setDraft("");
    inputRef.current?.focus();
  };

  if (state === null || !open) {
    return (
      <section id="intake-bot" aria-labelledby="intake-bot-title" className="panel scroll-mt-6 p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
          <div className="flex min-w-0 flex-1 basis-64 items-start gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#1C242C] text-[#22C55E] ring-1 ring-white/[0.07]">
              <Bot className="h-4 w-4" strokeWidth={1.75} aria-hidden />
            </span>
            <div className="min-w-0">
              <h2 id="intake-bot-title" className="text-[18px] font-semibold text-ink">
                Usage Intake Bot
              </h2>
              <p className="mt-0.5 text-[13px] text-muted">
                Answer a few quick questions, or type commands like{" "}
                {EXAMPLE_COMMANDS.map((command, i) => (
                  <Fragment key={command}>
                    <span className="text-ink">&quot;{command}&quot;</span>
                    {i < EXAMPLE_COMMANDS.length - 1 ? ", " : "."}
                  </Fragment>
                ))}
              </p>
            </div>
          </div>
          <button ref={launcherRef} type="button" onClick={handleLauncherClick} className="btn btn-lit">
            <MessageSquareText className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden />
            {state ? (
              <span>
                Resume Intake · Step <span className="num">{intakeStepNumber(state.step)}</span> of{" "}
                <span className="num">{TOTAL_STEPS}</span>
              </span>
            ) : (
              "Start Intake Questions"
            )}
          </button>
        </div>
      </section>
    );
  }

  const lastBotIndex = findLastBotIndex(state.messages);

  return (
    <section id="intake-bot" aria-labelledby="intake-bot-title" className="panel scroll-mt-6 p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#1C242C] text-[#22C55E] ring-1 ring-white/[0.07]">
            <Bot className="h-4 w-4" strokeWidth={1.75} aria-hidden />
          </span>
          <div className="min-w-0">
            <h2 id="intake-bot-title" className="text-[18px] font-semibold text-ink">
              Usage Intake Bot
            </h2>
            <StepIndicator step={state.step} />
          </div>
        </div>
        {/* The group may shrink so that on 320 px screens the Restart label wraps instead of overflowing. */}
        <div className="flex items-center gap-2">
          <button type="button" onClick={onRestart} className="btn">
            <RotateCcw className="h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden />
            Restart Intake Questions
          </button>
          <button
            type="button"
            onClick={handleMinimize}
            aria-label="Minimize intake bot"
            title="Minimize"
            className="btn w-11 shrink-0 px-0 lg:w-9"
          >
            <Minimize2 className="h-4 w-4" strokeWidth={1.5} aria-hidden />
          </button>
        </div>
      </div>

      {/* tabIndex lets keyboard users scroll the history. */}
      <div
        ref={logRef}
        role="log"
        aria-live="polite"
        aria-label="Intake conversation"
        tabIndex={0}
        className="well quiet-scroll mt-4 max-h-[22rem] space-y-3 overflow-y-auto p-3.5 sm:p-4"
      >
        {state.messages.length === 0 ? <p className="text-[13px] text-muted">No messages yet.</p> : null}
        {state.messages.map((message, index) =>
          message.role === "bot" ? (
            <BotMessage
              key={message.id}
              message={message}
              quickReplies={index === lastBotIndex ? message.quickReplies : undefined}
              onQuickReply={handleQuickReply}
            />
          ) : (
            <UserMessage key={message.id} text={message.text} />
          ),
        )}
      </div>

      <form onSubmit={handleSubmit} className="mt-3 flex items-stretch gap-2">
        {/* The .field ring is the focus indicator. The global :focus-visible rule is unlayered and
            beats `.field input { outline: none }`, hence !outline-none. self-stretch: the whole well takes clicks. */}
        <div className="field !rounded-full min-w-0 flex-1">
          <input
            ref={inputRef}
            type="text"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            aria-label="Reply to the intake bot"
            aria-describedby={HINT_ID}
            placeholder='Type a reply, e.g. "add fridge" or "AC 2h"'
            maxLength={MAX_REPLY_LENGTH}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            enterKeyHint="send"
            className="w-full min-w-0 self-stretch bg-transparent px-4 text-[15px] text-ink !outline-none placeholder:text-muted"
          />
        </div>
        <button
          type="submit"
          disabled={draft.trim().length === 0}
          aria-label="Send"
          className="btn btn-lit w-11 shrink-0 px-0 lg:w-10"
        >
          <Send className="h-4 w-4" strokeWidth={1.75} aria-hidden />
        </button>
      </form>
      <p id={HINT_ID} className="mt-2 text-[11px] text-muted">
        Changes apply to the simulator instantly.
      </p>
    </section>
  );
}

function StepIndicator({ step }: { step: IntakeStep }) {
  const current = intakeStepNumber(step);
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1">
      <span className="flex items-center gap-1" aria-hidden>
        {INTAKE_STEP_ORDER.map((s, i) => (
          <span key={s} className={`h-1.5 w-5 rounded-full ${i < current ? "bg-[#22C55E]" : "bg-[#242E38]"}`} />
        ))}
      </span>
      <p className="text-[13px] text-muted">
        Step <span className="num text-ink">{current}</span> of <span className="num">{TOTAL_STEPS}</span> ·{" "}
        <span className="text-ink">{INTAKE_STEP_LABEL[step]}</span>
      </p>
    </div>
  );
}

function BotMessage({
  message,
  quickReplies,
  onQuickReply,
}: {
  message: BillIntakeMessage;
  quickReplies: readonly IntakeQuickReply[] | undefined;
  onQuickReply: (reply: IntakeQuickReply, event: ButtonClick) => void;
}) {
  return (
    <div className="flex items-start gap-2.5">
      <span
        className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#1C242C] text-[#22C55E] ring-1 ring-white/[0.07]"
        aria-hidden
      >
        <Bot className="h-4 w-4" strokeWidth={1.75} />
      </span>
      <div className="min-w-0 max-w-[85%]">
        <div className="rounded-2xl rounded-tl-none border border-white/[0.06] bg-[#1C242C] px-3.5 py-2.5 shadow-sm">
          <p className="whitespace-pre-line break-words text-[15px] leading-normal text-ink">
            <span className="sr-only">Intake bot: </span>
            {message.text}
          </p>
          {message.appliedSummary ? <AppliedStrip summary={message.appliedSummary} /> : null}
        </div>
        {quickReplies && quickReplies.length > 0 ? (
          <div role="group" aria-label="Suggested replies" className="mt-2.5 flex flex-wrap gap-2">
            {quickReplies.map((reply, i) => (
              <button
                key={`${reply.id}:${i}`}
                type="button"
                onClick={(event) => onQuickReply(reply, event)}
                className="btn btn-outline-lit max-w-full px-3.5 lg:min-h-8"
              >
                {reply.label}
              </button>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}

function UserMessage({ text }: { text: string }) {
  return (
    <div className="flex justify-end">
      {/* Emerald-tinted user reply bubble, distinct from the Applied strip. */}
      <p className="max-w-[85%] whitespace-pre-line break-words rounded-2xl rounded-tr-none border border-[#22C55E]/30 bg-[#1DB954]/15 px-3.5 py-2.5 text-[15px] leading-normal text-ink">
        <span className="sr-only">You: </span>
        {text}
      </p>
    </div>
  );
}

function AppliedStrip({ summary }: { summary: string }) {
  const items = splitAppliedSummary(summary);
  if (items.length === 0) return null;
  return (
    <div className="mt-2.5 rounded-xl border border-[#22C55E]/25 bg-[#11241A] py-2 pl-3.5 pr-3 shadow-[inset_3px_0_0_#22C55E]">
      <p className="eyebrow !text-lit-soft">Applied</p>
      <ul className="mt-1 space-y-1">
        {items.map((item, i) => (
          <li key={`${i}:${item}`} className="flex items-start gap-2 text-[13px] leading-snug text-ink">
            <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-lit-soft" strokeWidth={1.75} aria-hidden />
            <span className="min-w-0 break-words">{item}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
