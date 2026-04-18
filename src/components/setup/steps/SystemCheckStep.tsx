import { useEffect, useState } from "react";
import { Check, Monitor, Wifi, Mic, Shield, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

const CHECKS = [
  { icon: Monitor, label: "Navigateur compatible", detail: "Chromium / WebRTC" },
  { icon: Monitor, label: "Résolution d'écran", detail: "≥ 1280×720" },
  { icon: Wifi, label: "Connexion réseau", detail: "Latence < 100ms" },
  { icon: Mic, label: "Périphériques audio", detail: "Microphone détecté" },
  { icon: Shield, label: "Certificat de sécurité", detail: "TLS 1.3 valide" },
];

interface Props {
  onAllChecked: () => void;
}

export function SystemCheckStep({ onAllChecked }: Props) {
  const [completed, setCompleted] = useState<number[]>([]);
  const [checking, setChecking] = useState<number | null>(null);

  useEffect(() => {
    let i = 0;
    const runNext = () => {
      if (i >= CHECKS.length) {
        setTimeout(onAllChecked, 600);
        return;
      }
      setChecking(i);
      const current = i;
      setTimeout(() => {
        setCompleted((prev) => [...prev, current]);
        setChecking(null);
        i++;
        setTimeout(runNext, 300);
      }, 800 + Math.random() * 400);
    };
    const t = setTimeout(runNext, 500);
    return () => clearTimeout(t);
  }, [onAllChecked]);

  return (
    <div className="w-full max-w-md mx-auto space-y-6 animate-fade-in">
      <div className="text-center space-y-2">
        <h2 className="text-lg font-semibold text-foreground">Vérification du système</h2>
        <p className="text-sm text-muted-foreground">
          Analyse de la compatibilité de votre poste…
        </p>
      </div>

      <div className="space-y-2">
        {CHECKS.map((check, i) => {
          const done = completed.includes(i);
          const active = checking === i;
          const Icon = check.icon;
          return (
            <div
              key={i}
              className={cn(
                "flex items-center gap-3 px-4 py-3 rounded-lg border transition-all duration-500",
                done && "bg-primary/5 border-primary/20",
                active && "bg-muted/50 border-border",
                !done && !active && "bg-transparent border-border/50 opacity-40"
              )}
            >
              <Icon className="w-4 h-4 text-muted-foreground shrink-0" />
              <div className="flex-1 min-w-0">
                <p className="text-sm text-foreground">{check.label}</p>
                <p className="text-xs text-muted-foreground">{check.detail}</p>
              </div>
              <div className="w-5 h-5 flex items-center justify-center">
                {active && <Loader2 className="w-4 h-4 text-primary animate-spin" />}
                {done && (
                  <div className="w-5 h-5 rounded-full bg-primary flex items-center justify-center animate-scale-in">
                    <Check className="w-3 h-3 text-primary-foreground" />
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {completed.length === CHECKS.length && (
        <p className="text-center text-xs text-primary animate-fade-in">
          Tous les tests réussis
        </p>
      )}
    </div>
  );
}
