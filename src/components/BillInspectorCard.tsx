"use client";

import { RotateCcw, Upload } from "lucide-react";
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
    <section className="panel p-5 sm:p-6" aria-labelledby="bill-inspector-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="bill-inspector-title" className="text-[18px] font-semibold text-ink">
            Bill Inspector
          </h2>
          <p className="mt-0.5 text-[13px] text-muted">{bill.title}</p>
        </div>
        <button type="button" onClick={onReset} className="btn">
          <RotateCcw className="h-4 w-4" strokeWidth={1.5} aria-hidden />
          Reset Simulation
        </button>
      </div>

      <div className="mt-4 flex flex-wrap gap-2">
        {SAMPLE_BUTTONS.map((s) => {
          const active = s.id === activeSampleId;
          return (
            <button key={s.id} type="button" onClick={() => onLoadSample(s.id)} aria-pressed={active} className="btn">
              <span className={`led ${active ? "" : "led-off"}`} aria-hidden />
              {s.label}
            </button>
          );
        })}
      </div>

      <div className="mt-5 grid grid-cols-2 gap-x-4 gap-y-4 sm:grid-cols-3">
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
        <div className="col-span-2 sm:col-span-1">
          <span className="eyebrow block">Total bill</span>
          <span className="num mt-1.5 flex min-h-11 items-center text-[18px] font-semibold text-ink lg:min-h-10">
            {formatPkr(bill.totalBillPkr)}
          </span>
        </div>
      </div>

      <div className="mt-5 border-t border-hairline pt-4">
        <button type="button" onClick={onOpenOcrModal} disabled={!onOpenOcrModal} className="btn btn-quiet">
          <Upload className="h-4 w-4" strokeWidth={1.5} aria-hidden />
          Upload Bill Image / PDF (Optional OCR)
        </button>
      </div>
    </section>
  );
}
