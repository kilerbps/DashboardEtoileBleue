import { CheckCircle2, Monitor, Server, User, Settings, ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";

interface Props {
  onFinish: () => void;
}

const SUMMARY = [
  { icon: Monitor, label: "Système vérifié" },
  { icon: Server, label: "Serveur connecté" },
  { icon: User, label: "Opérateur configuré" },
  { icon: Settings, label: "Préférences appliquées" },
];

export function ReadyStep({ onFinish }: Props) {
  return (
    <div className="flex flex-col items-center justify-center gap-8 text-center animate-fade-in">
      <div className="relative">
        <div className="w-16 h-16 rounded-full bg-primary/10 border border-primary/20 flex items-center justify-center animate-scale-in">
          <CheckCircle2 className="w-8 h-8 text-primary" />
        </div>
        <div className="absolute -inset-3 rounded-full bg-primary/5 blur-lg -z-10" />
      </div>

      <div className="space-y-2">
        <h2 className="text-lg font-semibold text-foreground">Configuration terminée</h2>
        <p className="text-sm text-muted-foreground max-w-sm">
          Votre poste est prêt. Vous pouvez accéder au centre d'appels.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-2 w-full max-w-xs">
        {SUMMARY.map((s, i) => {
          const Icon = s.icon;
          return (
            <div
              key={i}
              className="flex items-center gap-2 px-3 py-2 rounded-lg border border-primary/20 bg-primary/5"
              style={{ animationDelay: `${i * 100}ms` }}
            >
              <Icon className="w-3.5 h-3.5 text-primary" />
              <span className="text-xs text-foreground">{s.label}</span>
            </div>
          );
        })}
      </div>

      <Button onClick={onFinish} className="gap-2 px-6">
        Accéder au centre d'appels
        <ArrowRight className="w-4 h-4" />
      </Button>
    </div>
  );
}
