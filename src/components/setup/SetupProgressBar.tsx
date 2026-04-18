import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

const STEPS = [
  { label: "Bienvenue" },
  { label: "Système" },
  { label: "Serveur" },
  { label: "Opérateur" },
  { label: "Préférences" },
  { label: "Prêt" },
];

interface SetupProgressBarProps {
  currentStep: number;
}

export function SetupProgressBar({ currentStep }: SetupProgressBarProps) {
  return (
    <div className="w-full max-w-2xl mx-auto px-4">
      <div className="flex items-center justify-between">
        {STEPS.map((step, i) => {
          const done = i < currentStep;
          const active = i === currentStep;
          return (
            <div key={i} className="flex flex-col items-center gap-1.5 relative flex-1">
              {i > 0 && (
                <div
                  className={cn(
                    "absolute top-3.5 right-1/2 w-full h-px -translate-x-0",
                    done ? "bg-primary" : "bg-border"
                  )}
                  style={{ left: "-50%" }}
                />
              )}
              <div
                className={cn(
                  "relative z-10 w-7 h-7 rounded-full flex items-center justify-center text-xs font-medium transition-all duration-500",
                  done && "bg-primary text-primary-foreground",
                  active && "bg-primary text-primary-foreground ring-2 ring-primary/30 ring-offset-2 ring-offset-background",
                  !done && !active && "bg-muted text-muted-foreground"
                )}
              >
                {done ? <Check className="w-3.5 h-3.5" /> : i + 1}
              </div>
              <span
                className={cn(
                  "text-[10px] tracking-wide uppercase transition-colors duration-300",
                  active ? "text-primary font-medium" : done ? "text-foreground/70" : "text-muted-foreground"
                )}
              >
                {step.label}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
