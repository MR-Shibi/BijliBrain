"use client";

import { Bot, FileText, Plug, TrendingDown } from "lucide-react";
import { useCallback, useMemo, useState } from "react";
import ApplianceSimulator from "@/components/ApplianceSimulator";
import BillInspectorCard from "@/components/BillInspectorCard";
import BillIntakeBot from "@/components/BillIntakeBot";
import HeaderBar from "@/components/HeaderBar";
import OcrUploadModal from "@/components/OcrUploadModal";
import PolicyAssumptionsBar from "@/components/PolicyAssumptionsBar";
import ResultsDashboard from "@/components/ResultsDashboard";
import WhatsAppActionCard from "@/components/WhatsAppActionCard";
import { DEFAULT_APPLIANCES } from "@/data/appliances";
import { HERO_DEMO_APPLIANCES, HERO_DEMO_BATTERY_ALLOCATION, HERO_DEMO_BILL_ID } from "@/data/demoScenario";
import { SAMPLE_BILLS } from "@/data/sampleBills";
import { generateActionPlan } from "@/lib/actionPlanGenerator";
import { createInitialIntakeBot, processIntakeUserReply } from "@/lib/intakeBotEngine";
import { DEFAULT_BATTERY_PEAK_ALLOCATION_PERCENT, runBillSimulation } from "@/lib/tariffEngine";
import type {
  ActionPlan,
  ApplianceConfig,
  BillData,
  IntakeBotState,
  ParsedBillFields,
  SimulationResult,
  SlabCalcMode,
  SolarPolicyMode,
} from "@/types/bijli";

type DockSection = "bill" | "intake-bot" | "simulator" | "results";

const DOCK_ITEMS: readonly { id: DockSection; label: string; icon: typeof FileText }[] = [
  { id: "bill", label: "Bill", icon: FileText },
  { id: "intake-bot", label: "Bot", icon: Bot },
  { id: "simulator", label: "Loads", icon: Plug },
  { id: "results", label: "Savings", icon: TrendingDown },
];

export default function Home() {
  const [bill, setBill] = useState<BillData>(SAMPLE_BILLS[0]);
  const [activeSampleId, setActiveSampleId] = useState<string | null>(SAMPLE_BILLS[0].id);
  const [appliances, setAppliances] = useState<ApplianceConfig[]>(HERO_DEMO_APPLIANCES);
  const [solarPolicy, setSolarPolicy] = useState<SolarPolicyMode>("self_consumption");
  const [slabCalcMode, setSlabCalcMode] = useState<SlabCalcMode>("marginal_rate");
  const [batteryAllocation, setBatteryAllocation] = useState<number>(HERO_DEMO_BATTERY_ALLOCATION);
  const [ocrModalOpen, setOcrModalOpen] = useState(false);
  const [intakeBot, setIntakeBot] = useState<IntakeBotState | null>(null);
  const [intakeOpen, setIntakeOpen] = useState(false);
  const [activeDock, setActiveDock] = useState<DockSection>("bill");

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

  const actionPlan: ActionPlan = useMemo(
    () => generateActionPlan(bill, appliances, result, batteryAllocation),
    [bill, appliances, result, batteryAllocation],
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
    // The KE sample opens on its hero demo plan; other samples keep the current plan.
    if (sample.id === HERO_DEMO_BILL_ID) {
      setAppliances(HERO_DEMO_APPLIANCES);
      setBatteryAllocation(HERO_DEMO_BATTERY_ALLOCATION);
    }
  };

  const resetSimulation = () => {
    setAppliances(DEFAULT_APPLIANCES);
    setBatteryAllocation(DEFAULT_BATTERY_PEAK_ALLOCATION_PERCENT);
  };

  const updateAppliance = (id: string, patch: Partial<ApplianceConfig>) => {
    setAppliances((prev) => prev.map((a) => (a.id === id ? { ...a, ...patch } : a)));
  };

  const addAppliance = (appliance: ApplianceConfig) => {
    setAppliances((prev) => [...prev, appliance]);
  };

  const removeAppliance = (id: string) => {
    setAppliances((prev) => prev.filter((a) => a.id !== id));
  };

  // ---- Usage Intake Bot -------------------------------------------------
  const scrollToIntakeBot = () => {
    requestAnimationFrame(() => {
      const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      document.getElementById("intake-bot")?.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
    });
  };

  const startIntake = () => {
    setIntakeBot((prev) => prev ?? createInitialIntakeBot(bill, appliances));
    setIntakeOpen(true);
  };

  const restartIntake = () => {
    setIntakeBot(createInitialIntakeBot(bill, appliances));
    setIntakeOpen(true);
  };

  // Every bot reply feeds the same state as the manual controls, so the simulation,
  // routine and WhatsApp messages (useMemo above) recompute automatically.
  const sendIntakeReply = (userText: string) => {
    if (!intakeBot) return;
    const reply = processIntakeUserReply({ state: intakeBot, userText, bill, appliances, batteryAllocation });
    setIntakeBot(reply.nextState);
    setAppliances(reply.nextAppliances);
    setBatteryAllocation(reply.nextBatteryAllocation);
    if (reply.nextBillPatch && Object.keys(reply.nextBillPatch).length > 0) {
      updateBill({ ...bill, ...reply.nextBillPatch });
    }
  };

  const openOcrModal = useCallback(() => setOcrModalOpen(true), []);
  const closeOcrModal = useCallback(() => setOcrModalOpen(false), []);

  // Confirmed OCR values replace the bill's figures (peak-window overrides are kept),
  // then the Usage Intake Bot starts from the confirmed bill.
  const applyParsedBill = (fields: ParsedBillFields) => {
    const providerLabel = fields.provider === "K-Electric" ? "K-Electric" : "WAPDA / DISCO";
    const confirmedBill: BillData = {
      ...bill,
      ...fields,
      id: `uploaded_${fields.billingMonth}`,
      title: `Uploaded ${providerLabel} Bill (${fields.billingMonth})`,
    };
    updateBill(confirmedBill);
    setIntakeBot(createInitialIntakeBot(confirmedBill, appliances));
    setIntakeOpen(true);
    setOcrModalOpen(false);
    scrollToIntakeBot();
  };

  const jumpToSection = (id: DockSection) => {
    setActiveDock(id);
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    document.getElementById(id)?.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
  };

  return (
    <div className="flex min-h-full flex-1 flex-col">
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
        {/* min-w-0: content can never stretch the grid track wider than the screen. */}
        <div className="min-w-0 space-y-6 lg:col-span-7">
          <div id="bill" className="scroll-mt-6">
            <BillInspectorCard
              bill={bill}
              activeSampleId={activeSampleId}
              onBillChange={updateBill}
              onLoadSample={loadSample}
              onReset={resetSimulation}
              onOpenOcrModal={openOcrModal}
            />
          </div>
          <BillIntakeBot
            state={intakeBot}
            open={intakeOpen}
            onStart={startIntake}
            onSend={sendIntakeReply}
            onRestart={restartIntake}
            onMinimize={() => setIntakeOpen(false)}
          />
          <PolicyAssumptionsBar
            solarPolicy={solarPolicy}
            slabCalcMode={slabCalcMode}
            onSolarPolicyChange={setSolarPolicy}
            onSlabCalcModeChange={setSlabCalcMode}
          />
          <div id="simulator" className="scroll-mt-6">
            <ApplianceSimulator
              bill={bill}
              appliances={appliances}
              batteryAllocation={batteryAllocation}
              batteryPeakOffsetKwh={result.simulated.batteryPeakOffsetKwh}
              onBatteryAllocationChange={setBatteryAllocation}
              onApplianceChange={updateAppliance}
              onAddAppliance={addAppliance}
              onRemoveAppliance={removeAppliance}
            />
          </div>
        </div>

        <aside className="quiet-scroll min-w-0 space-y-5 lg:sticky lg:top-6 lg:col-span-5 lg:-mx-3 lg:max-h-[calc(100vh-3rem)] lg:self-start lg:overflow-y-auto lg:px-3 lg:pb-8">
          <div id="results" className="scroll-mt-6">
            <ResultsDashboard result={result} />
          </div>
          <div id="plan" className="scroll-mt-6">
            <WhatsAppActionCard plan={actionPlan} />
          </div>
        </aside>
      </main>

      <footer className="border-t border-hairline bg-header px-4 py-4 pb-24 text-center text-[11px] text-muted lg:pb-4">
        BijliBrain is an educational estimate, not an official K-Electric, DISCO or NEPRA bill calculation.
      </footer>

      {/* Mobile floating obsidian pill dock */}
      <nav
        aria-label="Quick section navigation"
        className="fixed bottom-4 left-1/2 z-40 flex -translate-x-1/2 items-center gap-1 rounded-full border border-white/[0.08] bg-[#192128]/95 px-2.5 py-1.5 shadow-[0_12px_32px_rgba(0,0,0,0.65)] backdrop-blur-xl lg:hidden"
      >
        {DOCK_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeDock === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => jumpToSection(item.id)}
              aria-current={active ? "location" : undefined}
              className={`flex flex-col items-center gap-0.5 rounded-full px-4 py-1.5 transition-colors ${
                active ? "bg-[#1DB954]/15 text-[#22C55E]" : "text-slate-400 hover:text-slate-200"
              }`}
            >
              <Icon className="h-4 w-4" strokeWidth={1.75} aria-hidden />
              <span className="text-[10px] font-semibold leading-none">{item.label}</span>
            </button>
          );
        })}
      </nav>

      {ocrModalOpen ? (
        <OcrUploadModal onClose={closeOcrModal} onApply={applyParsedBill} fallbackMonth={bill.billingMonth} />
      ) : null}
    </div>
  );
}
