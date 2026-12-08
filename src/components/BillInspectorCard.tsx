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
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6" aria-labelledby="bill-inspector-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="bill-inspector-title" className="flex items-center gap-2 text-lg font-bold text-slate-900">
            <FileText className="h-5 w-5 text-slate-500" aria-hidden />
            Bill Inspector
          </h2>
          <p className="mt-0.5 text-sm text-slate-600">{bill.title}</p>
        </div>
        <button
          type="button"
          onClick={onReset}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
        >
          <RotateCcw className="h-4 w-4" aria-hidden />
          Reset Simulation
        </button>
      </div>

      <div className="mt-4 flex flex-wrap gap-2">
        {SAMPLE_BUTTONS.map((s) => {
          const active = s.id === activeSampleId;
          return (
            <button
              key={s.id}
              type="button"
              onClick={() => onLoadSample(s.id)}
              aria-pressed={active}
              className={`rounded-lg px-3.5 py-2 text-sm font-semibold transition-colors ${
                active
                  ? "bg-emerald-600 text-white shadow-sm"
                  : "bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200 hover:bg-emerald-100"
              }`}
            >
              {s.label}
            </button>
          );
        })}
      </div>

      <div className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-3">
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
        <div className="col-span-2 flex flex-col justify-end sm:col-span-1">
          <span className="text-xs font-semibold uppercase tracking-wide text-slate-600">Total bill</span>
          <span className="mt-1 py-2 text-lg font-bold text-slate-900">{formatPkr(bill.totalBillPkr)}</span>
        </div>
      </div>

      <div className="mt-5 border-t border-slate-100 pt-4">
        <button
          type="button"
          onClick={onOpenOcrModal}
          disabled={!onOpenOcrModal}
          className="inline-flex items-center gap-2 rounded-lg border border-dashed border-slate-300 px-3.5 py-2 text-sm font-semibold text-slate-600 hover:border-slate-400 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Upload className="h-4 w-4" aria-hidden />
          Upload Bill Image / PDF (Optional OCR)
        </button>
      </div>
    </section>
  );
}
