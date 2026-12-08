"use client";

import { MessageCircle } from "lucide-react";
import { useCallback, useMemo, useState } from "react";
import ApplianceSimulator from "@/components/ApplianceSimulator";
import BillInspectorCard from "@/components/BillInspectorCard";
import HeaderBar from "@/components/HeaderBar";
import OcrPlaceholderModal from "@/components/OcrPlaceholderModal";
import PolicyAssumptionsBar from "@/components/PolicyAssumptionsBar";
import ResultsDashboard from "@/components/ResultsDashboard";
import { DEFAULT_APPLIANCES } from "@/data/appliances";
import { SAMPLE_BILLS } from "@/data/sampleBills";
import { DEFAULT_BATTERY_PEAK_ALLOCATION_PERCENT, runBillSimulation } from "@/lib/tariffEngine";
import type { ApplianceConfig, BillData, SimulationResult, SlabCalcMode, SolarPolicyMode } from "@/types/bijli";

export default function Home() {
  const [bill, setBill] = useState<BillData>(SAMPLE_BILLS[0]);
  const [activeSampleId, setActiveSampleId] = useState<string | null>(SAMPLE_BILLS[0].id);
  const [appliances, setAppliances] = useState<ApplianceConfig[]>(DEFAULT_APPLIANCES);
  const [solarPolicy, setSolarPolicy] = useState<SolarPolicyMode>("self_consumption");
  const [slabCalcMode, setSlabCalcMode] = useState<SlabCalcMode>("marginal_rate");
  const [batteryAllocation, setBatteryAllocation] = useState<number>(DEFAULT_BATTERY_PEAK_ALLOCATION_PERCENT);
  const [ocrModalOpen, setOcrModalOpen] = useState(false);

  const result: SimulationResult = useMemo(
    () =>
      runBillSimulation({
        bill,
        appliances,
        solarPolicy,
        slabCalcMode,
        batteryPeakAllocationPercent: batteryAllocation,
      }),
    [bill, appliances, solarPolicy, slabCalcMode, batteryAllocation],
  );

  // Any hand edit means the bill no longer matches a sample exactly.
  const updateBill = (next: BillData) => {
    setBill(next);
    setActiveSampleId(null);
  };

  const loadSample = (sampleId: string) => {
    const sample = SAMPLE_BILLS.find((b) => b.id === sampleId);
    if (!sample) return;
    setBill(sample);
    setActiveSampleId(sample.id);
  };

  const resetSimulation = () => {
    setAppliances(DEFAULT_APPLIANCES);
    setBatteryAllocation(DEFAULT_BATTERY_PEAK_ALLOCATION_PERCENT);
  };

  const updateAppliance = (id: string, patch: Partial<ApplianceConfig>) => {
    setAppliances((prev) => prev.map((a) => (a.id === id ? { ...a, ...patch } : a)));
  };

  const openOcrModal = useCallback(() => setOcrModalOpen(true), []);
  const closeOcrModal = useCallback(() => setOcrModalOpen(false), []);

  return (
    <div className="flex min-h-full flex-1 flex-col bg-slate-50">
      <HeaderBar
        provider={bill.provider}
        season={bill.season}
        activePeakWindow={result.activePeakWindow}
        customPeakStart={bill.customPeakStart}
        customPeakEnd={bill.customPeakEnd}
        onProviderChange={(provider) => updateBill({ ...bill, provider })}
        onSeasonChange={(season) => updateBill({ ...bill, season })}
        onCustomPeakChange={(customPeakStart, customPeakEnd) => updateBill({ ...bill, customPeakStart, customPeakEnd })}
      />

      <main className="mx-auto grid w-full max-w-7xl flex-1 gap-6 px-4 py-6 sm:px-6 lg:grid-cols-12 lg:px-8">
        <div className="space-y-6 lg:col-span-7">
          <BillInspectorCard
            bill={bill}
            activeSampleId={activeSampleId}
            onBillChange={updateBill}
            onLoadSample={loadSample}
            onReset={resetSimulation}
            onOpenOcrModal={openOcrModal}
          />
          <PolicyAssumptionsBar
            solarPolicy={solarPolicy}
            slabCalcMode={slabCalcMode}
            onSolarPolicyChange={setSolarPolicy}
            onSlabCalcModeChange={setSlabCalcMode}
          />
          <ApplianceSimulator
            bill={bill}
            appliances={appliances}
            batteryAllocation={batteryAllocation}
            batteryPeakOffsetKwh={result.simulated.batteryPeakOffsetKwh}
            onBatteryAllocationChange={setBatteryAllocation}
            onApplianceChange={updateAppliance}
          />
        </div>

        <aside className="space-y-6 lg:col-span-5 lg:sticky lg:top-6 lg:max-h-[calc(100vh-3rem)] lg:self-start lg:overflow-y-auto">
          <ResultsDashboard result={result} />

          {/* Phase 4 slot: WhatsAppActionCard */}
          <div className="flex items-center gap-3 rounded-2xl border-2 border-dashed border-slate-300 bg-white/60 p-5 text-slate-500">
            <MessageCircle className="h-6 w-6 shrink-0" aria-hidden />
            <div>
              <p className="text-sm font-semibold text-slate-700">WhatsApp action plan</p>
              <p className="text-xs">Share your load-shifting plan with family. Coming in Phase 4.</p>
            </div>
          </div>
        </aside>
      </main>

      <footer className="border-t border-slate-200 bg-white py-4 text-center text-xs text-slate-500">
        BijliBrain is an educational estimate, not an official K-Electric, DISCO or NEPRA bill calculation.
      </footer>

      <OcrPlaceholderModal open={ocrModalOpen} onClose={closeOcrModal} />
    </div>
  );
}
