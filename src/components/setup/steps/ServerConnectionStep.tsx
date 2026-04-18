import { useEffect, useState } from "react";
import { Server, Lock, Zap, Check, Loader2 } from "lucide-react";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";

interface Props {
  onConnected: () => void;
}

const PHASES = [
  { label: "Résolution DNS", icon: Server },
  { label: "Handshake TLS", icon: Lock },
  { label: "Authentification API", icon: Zap },
];

export function ServerConnectionStep({ onConnected }: Props) {
  const [progress, setProgress] = useState(0);
  const [phase, setPhase] = useState(0);
  const [done, setDone] = useState(false);

  useEffect(() => {
    let p = 0;
    const interval = setInterval(() => {
      p += Math.random() * 4 + 1;
      if (p >= 100) {
        p = 100;
        clearInterval(interval);
        setDone(true);
        setTimeout(onConnected, 800);
      }
      setProgress(Math.min(p, 100));
      if (p > 33 && p <= 66) setPhase(1);
      else if (p > 66) setPhase(2);
    }, 80);
    return () => clearInterval(interval);
  }, [onConnected]);

  return (
    <div className="w-full max-w-md mx-auto space-y-8 animate-fade-in">
      <div className="text-center space-y-2">
        <h2 className="text-lg font-semibold text-foreground">Connexion au serveur</h2>
        <p className="text-sm text-muted-foreground">
          Établissement d'une connexion sécurisée…
        </p>
      </div>

      <div className="space-y-3">
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span className="font-mono">api.etoilebleue.cd</span>
          <span>{Math.round(progress)}%</span>
        </div>
        <Progress value={progress} className="h-1.5" />
      </div>

      <div className="space-y-2">
        {PHASES.map((p, i) => {
          const active = phase === i && !done;
          const completed = phase > i || done;
          const Icon = p.icon;
          return (
            <div
              key={i}
              className={cn(
                "flex items-center gap-3 px-4 py-2.5 rounded-lg border transition-all duration-300",
                completed && "border-primary/20 bg-primary/5",
                active && "border-border bg-muted/30",
                !completed && !active && "border-border/30 opacity-30"
              )}
            >
              <Icon className="w-4 h-4 text-muted-foreground" />
              <span className="text-sm text-foreground flex-1">{p.label}</span>
              {active && <Loader2 className="w-4 h-4 text-primary animate-spin" />}
              {completed && (
                <div className="w-5 h-5 rounded-full bg-primary flex items-center justify-center animate-scale-in">
                  <Check className="w-3 h-3 text-primary-foreground" />
                </div>
              )}
            </div>
          );
        })}
      </div>

      {done && (
        <div className="text-center space-y-1 animate-fade-in">
          <p className="text-sm text-primary font-medium">Connecté</p>
          <p className="text-xs text-muted-foreground font-mono">Latence : 12ms • TLS 1.3</p>
        </div>
      )}
    </div>
  );
}
