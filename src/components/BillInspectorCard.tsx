"use client";

import { FileText, RotateCcw, Upload } from "lucide-react";
import NumberField from "@/components/ui/NumberField";
import { formatPkr } from "@/lib/format";
import type { BillData } from "@/types/bijli";

const SAMPLE_BUTTONS: readonly { id: string; label: string }[] = [
  { id: "ke_solar_tou_640", label: "Try Sample Bill: KE Solar ToU (640u)" },
  { id: "wapda_standard_435", label: "Try WAPDA Standard (435u)" },
];

interface BillInspectorCardProps {
  bill: BillData;
  activeSampleId: string | null;
  onBillChange: (bill: BillData) => void;
  onLoadSample: (sampleId: string) => void;
  onReset: () => void;
  onOpenOcrModal?: () => void;
}

export default function BillInspectorCard({
  bill,
  activeSampleId,
  onBillChange,
  onLoadSample,
  onReset,
  onOpenOcrModal,
}: BillInspectorCardProps) {
  // Keep totals consistent: total = peak + off-peak, bill = energy + taxes.
  const setPeak = (unitsPeak: number) =>
    onBillChange({ ...bill, unitsPeak, unitsConsumedTotal: unitsPeak + bill.unitsOffPeak });
  const setOffPeak = (unitsOffPeak: number) =>
    onBillChange({ ...bill, unitsOffPeak, unitsConsumedTotal: bill.unitsPeak + unitsOffPeak });
  const setTotal = (unitsConsumedTotal: number) => {
    const unitsPeak = Math.min(bill.unitsPeak, unitsConsumedTotal);
    onBillChange({ ...bill, unitsConsumedTotal, unitsPeak, unitsOffPeak: unitsConsumedTotal - unitsPeak });
  };
  const setEnergy = (energyChargesPkr: number) =>
    onBillChange({ ...bill, energyChargesPkr, totalBillPkr: energyChargesPkr + bill.taxesAndSurchargesPkr });
  const setTaxes = (taxesAndSurchargesPkr: number) =>
    onBillChange({ ...bill, taxesAndSurchargesPkr, totalBillPkr: bill.energyChargesPkr + taxesAndSurchargesPkr });

  return (
    <section className="panel relative overflow-hidden p-5 sm:p-6" aria-labelledby="bill-inspector-title">
      <svg
        aria-hidden
        viewBox="0 0 240 160"
        fill="none"
        className="pointer-events-none absolute -right-10 -top-10 h-44 w-60 opacity-[0.06]"
      >
        <path d="M10 130C60 70 120 150 220 35" stroke="white" strokeWidth="1.5" />
        <path d="M20 150C75 90 135 160 235 50" stroke="white" strokeWidth="1.5" />
        <path d="M0 110C50 50 110 130 210 15" stroke="white" strokeWidth="1.5" />
      </svg>

      <div className="relative flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#1C242C] text-[#22C55E] ring-1 ring-white/[0.07]">
            <FileText className="h-4 w-4" strokeWidth={1.75} aria-hidden />
          </span>
          <div>
            <h2 id="bill-inspector-title" className="text-[18px] font-semibold text-ink">
              Bill Inspector
            </h2>
            <p className="mt-0.5 text-[13px] text-muted">{bill.title}</p>
          </div>
        </div>
        <button type="button" onClick={onReset} className="btn shrink-0">
          <RotateCcw className="h-4 w-4" strokeWidth={1.5} aria-hidden />
          Reset Simulation
        </button>
      </div>

      <div className="relative mt-4 flex flex-wrap gap-2.5">
        {SAMPLE_BUTTONS.map((s) => {
          const active = s.id === activeSampleId;
          return (
            <button
              key={s.id}
              type="button"
              onClick={() => onLoadSample(s.id)}
              aria-pressed={active}
              className={`btn ${active ? "btn-lit" : "btn-outline-lit"}`}
            >
              {s.label}
            </button>
          );
        })}
      </div>

      <div className="relative mt-5 grid grid-cols-2 gap-x-4 gap-y-4 sm:grid-cols-3">
        <NumberField label="Total units" suffix="kWh" value={bill.unitsConsumedTotal} onValueChange={setTotal} hint="= Peak + Off-peak" />
        <NumberField label="Peak units" suffix="kWh" value={bill.unitsPeak} onValueChange={setPeak} />
        <NumberField label="Off-peak units" suffix="kWh" value={bill.unitsOffPeak} onValueChange={setOffPeak} />
        <NumberField
          label="Solar exported"
          suffix="kWh"
          value={bill.unitsExportedSolar}
          onValueChange={(unitsExportedSolar) => onBillChange({ ...bill, unitsExportedSolar })}
        />
        <NumberField
          label="Battery capacity"
          suffix="kWh"
          step={0.5}
          value={bill.batteryCapacityKwh}
          onValueChange={(batteryCapacityKwh) => onBillChange({ ...bill, batteryCapacityKwh })}
        />
        <div className="hidden sm:block" aria-hidden />
        <NumberField label="Energy charges" suffix="PKR" step={100} value={bill.energyChargesPkr} onValueChange={setEnergy} />
        <NumberField label="Taxes & surcharges" suffix="PKR" step={100} value={bill.taxesAndSurchargesPkr} onValueChange={setTaxes} />
        <div className="col-span-2 flex flex-col justify-center rounded-2xl border border-white/[0.06] bg-[#1C242C] px-4 py-2.5 sm:col-span-1">
          <span className="eyebrow block">Total bill</span>
          <span className="num mt-1 text-[18px] font-semibold text-ink">{formatPkr(bill.totalBillPkr)}</span>
        </div>
      </div>

      <div className="relative mt-5 border-t border-hairline pt-4">
        <button
          type="button"
          onClick={onOpenOcrModal}
          disabled={!onOpenOcrModal}
          className="inline-flex min-h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-full border border-dashed border-[#22C55E]/40 bg-[#1C242C]/60 px-4 text-[13px] font-semibold text-[#4ADE80] transition-colors hover:border-[#22C55E]/80 hover:bg-[#22C55E]/10 disabled:cursor-not-allowed disabled:opacity-40 sm:w-auto lg:min-h-9"
        >
          <Upload className="h-4 w-4" strokeWidth={1.75} aria-hidden />
          Upload Bill Image / PDF (Optional OCR)
        </button>
      </div>
    </section>
  );
}
