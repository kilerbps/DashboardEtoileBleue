import { useState, useCallback } from "react";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SetupProgressBar } from "./SetupProgressBar";
import { WelcomeStep } from "./steps/WelcomeStep";
import { SystemCheckStep } from "./steps/SystemCheckStep";
import { ServerConnectionStep } from "./steps/ServerConnectionStep";
import { OperatorConfigStep } from "./steps/OperatorConfigStep";
import { PreferencesStep } from "./steps/PreferencesStep";
import { ReadyStep } from "./steps/ReadyStep";

interface Props {
  onComplete: () => void;
}

export function SetupWizard({ onComplete }: Props) {
  const [step, setStep] = useState(0);
  const [autoAdvanceDone, setAutoAdvanceDone] = useState<Record<number, boolean>>({});

  const next = useCallback(() => setStep((s) => Math.min(s + 1, 5)), []);
  const prev = useCallback(() => setStep((s) => Math.max(s - 1, 0)), []);

  const markAutoAdvance = useCallback(
    (s: number) => setAutoAdvanceDone((p) => ({ ...p, [s]: true })),
    []
  );

  const handleSystemDone = useCallback(() => {
    markAutoAdvance(1);
  }, [markAutoAdvance]);

  const handleServerDone = useCallback(() => {
    markAutoAdvance(2);
  }, [markAutoAdvance]);

  const showNav = step >= 1 && step <= 4;
  const canNext =
    (step === 1 && autoAdvanceDone[1]) ||
    (step === 2 && autoAdvanceDone[2]) ||
    step === 3 ||
    step === 4;

  return (
    <div className="fixed inset-0 z-[9999] bg-background flex flex-col">
      {/* Header */}
      <div className="flex-none pt-10 pb-6">
        <SetupProgressBar currentStep={step} />
      </div>

      {/* Content */}
      <div className="flex-1 flex items-center justify-center px-6 overflow-y-auto">
        <div key={step} className="w-full">
          {step === 0 && <WelcomeStep onNext={next} />}
          {step === 1 && <SystemCheckStep onAllChecked={handleSystemDone} />}
          {step === 2 && <ServerConnectionStep onConnected={handleServerDone} />}
          {step === 3 && <OperatorConfigStep />}
          {step === 4 && <PreferencesStep />}
          {step === 5 && <ReadyStep onFinish={onComplete} />}
        </div>
      </div>

      {/* Footer nav */}
      {showNav && (
        <div className="flex-none flex items-center justify-between px-8 py-6 border-t border-border">
          <Button variant="ghost" onClick={prev} className="gap-2 text-muted-foreground">
            <ArrowLeft className="w-4 h-4" />
            Précédent
          </Button>
          <Button onClick={next} disabled={!canNext} className="gap-2">
            Suivant
            <ArrowRight className="w-4 h-4" />
          </Button>
        </div>
      )}
    </div>
  );
}
