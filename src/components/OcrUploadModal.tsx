"use client";

import { CheckCircle2, FileUp, Loader2, ScanText, TriangleExclamationPoint, X } from "lucide-react";
import { useEffect, useRef, useState, type DragEvent } from "react";
import NumberField from "@/components/ui/NumberField";
import SegmentedControl, { type SegmentOption } from "@/components/ui/SegmentedControl";
import { coerceParsedBillFields, isValidBillingMonth, seasonForMonth } from "@/lib/billFields";
import { MAX_UPLOAD_BYTES, resolveUploadMimeType, UPLOAD_ACCEPT } from "@/lib/uploads";
import type { ParseBillSource, ParsedBillFields, ProviderType, SeasonType } from "@/types/bijli";

const PROVIDER_OPTIONS: readonly SegmentOption<ProviderType>[] = [
  { value: "K-Electric", label: "K-Electric" },
  { value: "WAPDA_DISCO", label: "WAPDA / DISCO" },
];

const SEASON_OPTIONS: readonly SegmentOption<SeasonType>[] = [
  { value: "winter", label: "Winter" },
  { value: "summer", label: "Summer" },
];

const SOURCE_LABEL: Record<ParseBillSource, string> = {
  gemini: "Read by Gemini Vision",
  openai: "Read by OpenAI Vision",
  demo_fallback: "Demo values",
};

interface ExtractionMeta {
  source: ParseBillSource;
  fallbackUsed: boolean;
  notes?: string;
}

type Phase = "select" | "parsing" | "review";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isSource(value: unknown): value is ParseBillSource {
  return value === "gemini" || value === "openai" || value === "demo_fallback";
}

function formatBytes(bytes: number): string {
  return bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

interface OcrUploadModalProps {
  onClose: () => void;
  onApply: (fields: ParsedBillFields) => void;
  /** Used when the extraction has no readable month. */
  fallbackMonth: string;
}

/** Mount only while open, so every opening starts fresh. */
export default function OcrUploadModal({ onClose, onApply, fallbackMonth }: OcrUploadModalProps) {
  const [phase, setPhase] = useState<Phase>("select");
  const [file, setFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<ParsedBillFields | null>(null);
  const [meta, setMeta] = useState<ExtractionMeta | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    dialogRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      abortRef.current?.abort();
    };
  }, [onClose]);

  const pickFile = (candidate: File | undefined) => {
    setError(null);
    if (!candidate) return;
    if (!resolveUploadMimeType(candidate.name, candidate.type)) {
      setError("Unsupported file type. Upload a JPG, PNG, WEBP, HEIC image or a PDF.");
      return;
    }
    if (candidate.size > MAX_UPLOAD_BYTES) {
      setError("File is larger than 10 MB.");
      return;
    }
    setFile(candidate);
  };

  const onDrop = (e: DragEvent<HTMLLabelElement>) => {
    e.preventDefault();
    setDragging(false);
    pickFile(e.dataTransfer.files[0]);
  };

  const runExtraction = async (mode: "file" | "demo") => {
    setError(null);
    setPhase("parsing");
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      let init: RequestInit;
      if (mode === "file" && file) {
        const form = new FormData();
        form.append("file", file);
        init = { method: "POST", body: form };
      } else {
        init = {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ demo: true }),
        };
      }

      const res = await fetch("/api/parse-bill", { ...init, signal: controller.signal });
      const data: unknown = await res.json().catch(() => null);

      if (!isRecord(data) || data.ok !== true) {
        const message =
          isRecord(data) && typeof data.error === "string" ? data.error : `Upload failed (HTTP ${res.status}).`;
        throw new Error(message);
      }

      setFields(coerceParsedBillFields(data.fields, fallbackMonth));
      setMeta({
        source: isSource(data.source) ? data.source : "demo_fallback",
        fallbackUsed: data.fallbackUsed === true,
        notes: typeof data.notes === "string" ? data.notes : undefined,
      });
      setPhase("review");
    } catch (err) {
      if (controller.signal.aborted) return;
      setError(err instanceof Error ? err.message : "Something went wrong while reading the bill.");
      setPhase("select");
    }
  };

  const update = <K extends keyof ParsedBillFields>(key: K, value: ParsedBillFields[K]) =>
    setFields((prev) => (prev ? { ...prev, [key]: value } : prev));

  const unitsMismatch = fields ? Math.abs(fields.unitsPeak + fields.unitsOffPeak - fields.unitsConsumedTotal) > 0.5 : false;
  const billMismatch = fields
    ? Math.abs(fields.energyChargesPkr + fields.taxesAndSurchargesPkr - fields.totalBillPkr) > 1
    : false;
  const monthValid = fields ? isValidBillingMonth(fields.billingMonth) : false;

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/75 p-4 backdrop-blur-sm sm:items-center" onClick={onClose}>
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="ocr-modal-title"
        className="w-full max-w-2xl rounded-[28px] border border-white/10 bg-[#141A20] shadow-[0_24px_64px_rgba(0,0,0,0.8)] outline-none"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-hairline p-5">
          <div>
            <h2 id="ocr-modal-title" className="text-[18px] font-semibold text-ink">
              Upload Bill (Optional OCR)
            </h2>
            <p className="mt-0.5 text-[13px] text-muted">
              We read the key numbers, then you confirm them. Nothing is applied until you press confirm.
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="btn !min-h-9 !w-9 !p-0">
            <X className="h-4 w-4" strokeWidth={1.5} aria-hidden />
          </button>
        </div>

        <div className="p-5">
          {error ? (
            <p role="alert" className="mb-4 flex items-start gap-2 rounded-xl border border-[#FB7185]/30 bg-hot-fill px-3.5 py-2.5 text-[13px] font-medium text-hot-soft">
              <TriangleExclamationPoint className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden />
              {error}
            </p>
          ) : null}

          {phase === "select" ? (
            <>
              <label
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={onDrop}
                className={`well flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed px-4 py-9 text-center transition-colors duration-200 ease-machine focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-lit-soft ${
                  dragging ? "border-[#22C55E] bg-[#1DB954]/10" : "border-white/[0.12] hover:border-white/25"
                }`}
              >
                <span className="flex h-12 w-12 items-center justify-center rounded-full bg-[#1C242C] text-[#22C55E] ring-1 ring-white/[0.08]">
                  <FileUp className="h-6 w-6" strokeWidth={1.5} aria-hidden />
                </span>
                <span className="text-[15px] font-semibold text-ink">
                  {file ? file.name : "Drop a bill photo or PDF here, or click to choose"}
                </span>
                <span className="num text-[11px] text-muted">
                  {file ? formatBytes(file.size) : "JPG, PNG, WEBP, HEIC or PDF · up to 10 MB"}
                </span>
                <input type="file" accept={UPLOAD_ACCEPT} className="sr-only" onChange={(e) => pickFile(e.target.files?.[0])} />
              </label>

              <div className="mt-4 flex flex-col gap-2.5 sm:flex-row">
                <button type="button" onClick={() => runExtraction("file")} disabled={!file} className="btn btn-lit flex-1">
                  <ScanText className="h-4 w-4" strokeWidth={1.75} aria-hidden />
                  Read Bill
                </button>
                <button type="button" onClick={() => runExtraction("demo")} className="btn btn-outline-lit flex-1">
                  Try Sample Extraction (no file)
                </button>
              </div>
              <p className="mt-3 text-[13px] text-muted">
                If the server has a Gemini or OpenAI key configured, your file is sent to that service to be read. Without a
                key, demo values are shown instead.
              </p>
            </>
          ) : null}

          {phase === "parsing" ? (
            <div className="flex flex-col items-center gap-3 py-12 text-muted" aria-live="polite">
              <Loader2 className="h-7 w-7 animate-spin text-[#22C55E]" strokeWidth={1.75} aria-hidden />
              <p className="text-[15px] font-semibold text-ink">Reading your bill…</p>
            </div>
          ) : null}

          {phase === "review" && fields && meta ? (
            <>
              <div className="rounded-2xl border border-[#22C55E]/30 bg-lit-deep p-4 shadow-[inset_3px_0_0_#22C55E]">
                <p className="flex items-start gap-2 text-[15px] font-semibold text-ink">
                  <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-lit-soft" strokeWidth={1.75} aria-hidden />
                  We found these values — please confirm or edit before calculating
                </p>
                {meta.fallbackUsed ? (
                  <span className="ml-7 mt-2 inline-block rounded-full bg-peak-fill px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-peak-soft ring-1 ring-[#F59E0B]/30">
                    Demo values
                  </span>
                ) : (
                  <p className="eyebrow ml-7 mt-1.5 !text-lit-soft">{SOURCE_LABEL[meta.source]}</p>
                )}
              </div>
              {meta.fallbackUsed && meta.notes ? (
                <p className="mt-3 flex items-start gap-2 rounded-xl border border-[#F59E0B]/30 bg-peak-fill px-3.5 py-2.5 text-[13px] font-medium text-peak-soft">
                  <TriangleExclamationPoint className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.5} aria-hidden />
                  {meta.notes}
                </p>
              ) : meta.notes ? (
                <p className="mt-3 text-[13px] text-muted">{meta.notes}</p>
              ) : null}

              <div className="mt-4 grid gap-4 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <span className="eyebrow block">Provider</span>
                  <div className="mt-1.5">
                    <SegmentedControl ariaLabel="Provider" options={PROVIDER_OPTIONS} value={fields.provider} onValueChange={(v) => update("provider", v)} />
                  </div>
                </div>
                <div>
                  <span className="eyebrow block">Season</span>
                  <div className="mt-1.5">
                    <SegmentedControl ariaLabel="Season" options={SEASON_OPTIONS} value={fields.season} onValueChange={(v) => update("season", v)} />
                  </div>
                </div>
                <div>
                  <label htmlFor="ocr-month" className="eyebrow block">
                    Billing month
                  </label>
                  <div className="field mt-1.5">
                    <input
                      id="ocr-month"
                      type="month"
                      value={fields.billingMonth}
                      onChange={(e) => {
                        const billingMonth = e.target.value;
                        const season = seasonForMonth(billingMonth);
                        setFields((prev) => (prev ? { ...prev, billingMonth, ...(season ? { season } : {}) } : prev));
                      }}
                      className="num w-full bg-transparent px-3.5 text-[15px] font-medium text-ink"
                    />
                  </div>
                </div>

                <NumberField label="Total units" suffix="kWh" value={fields.unitsConsumedTotal} onValueChange={(v) => update("unitsConsumedTotal", v)} />
                <NumberField label="Peak units" suffix="kWh" value={fields.unitsPeak} onValueChange={(v) => update("unitsPeak", v)} />
                <NumberField label="Off-peak units" suffix="kWh" value={fields.unitsOffPeak} onValueChange={(v) => update("unitsOffPeak", v)} />
                <NumberField label="Solar exported" suffix="kWh" value={fields.unitsExportedSolar} onValueChange={(v) => update("unitsExportedSolar", v)} />
                <NumberField
                  label="Battery capacity"
                  suffix="kWh"
                  step={0.5}
                  value={fields.batteryCapacityKwh}
                  onValueChange={(v) => update("batteryCapacityKwh", v)}
                  hint="Not printed on bills"
                />
                <NumberField label="Energy charges" suffix="PKR" step={100} value={fields.energyChargesPkr} onValueChange={(v) => update("energyChargesPkr", v)} />
                <NumberField label="Taxes & surcharges" suffix="PKR" step={100} value={fields.taxesAndSurchargesPkr} onValueChange={(v) => update("taxesAndSurchargesPkr", v)} />
                <NumberField label="Total bill" suffix="PKR" step={100} value={fields.totalBillPkr} onValueChange={(v) => update("totalBillPkr", v)} />
              </div>

              {unitsMismatch || billMismatch || !monthValid ? (
                <ul className="mt-4 space-y-1 rounded-xl border border-[#F59E0B]/30 bg-peak-fill px-3.5 py-2.5 text-[13px] text-peak-soft">
                  {unitsMismatch ? (
                    <li>
                      Peak + off-peak (<span className="num">{fields.unitsPeak + fields.unitsOffPeak}</span>) doesn&apos;t equal total units (
                      <span className="num">{fields.unitsConsumedTotal}</span>). The simulator uses the peak and off-peak figures.
                    </li>
                  ) : null}
                  {billMismatch ? (
                    <li>Energy charges + taxes doesn&apos;t equal the total bill. Double-check these three numbers.</li>
                  ) : null}
                  {!monthValid ? <li>Choose the billing month.</li> : null}
                </ul>
              ) : null}

              <div className="mt-5 flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  onClick={() => {
                    setPhase("select");
                    setFields(null);
                    setMeta(null);
                  }}
                  className="btn"
                >
                  Upload a different bill
                </button>
                <button type="button" onClick={() => onApply(fields)} disabled={!monthValid} className="btn btn-lit">
                  <CheckCircle2 className="h-4 w-4" strokeWidth={1.75} aria-hidden />
                  Confirm &amp; Apply to Simulator
                </button>
              </div>
              <p className="mt-3 text-right text-[13px] text-muted">
                Next, the Usage Intake Bot asks a few quick questions about your appliances.
              </p>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}
