import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";

interface Props {
  onNext: () => void;
}

export function WelcomeStep({ onNext }: Props) {
  return (
    <div className="flex flex-col items-center justify-center gap-8 text-center animate-fade-in">
      <div className="relative">
        <div className="w-20 h-20 rounded-2xl bg-primary/10 border border-primary/20 flex items-center justify-center overflow-hidden">
          <img src="./logo-etoile.svg" alt="Étoile Bleue" className="w-14 h-14" />
        </div>
        <div className="absolute -inset-4 rounded-3xl bg-primary/5 blur-xl -z-10" />
      </div>

      <div className="space-y-3">
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">
          PABX Étoile Bleue
        </h1>
        <p className="text-sm text-muted-foreground max-w-md leading-relaxed">
          Système de gestion des appels d'urgence — Centre d'Appels Intégré
        </p>
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-muted/50 border border-border">
          <span className="text-xs font-mono text-muted-foreground">v3.2.1</span>
          <span className="w-1 h-1 rounded-full bg-primary" />
          <span className="text-xs text-muted-foreground">Build stable</span>
        </div>
      </div>

      <p className="text-sm text-muted-foreground max-w-sm">
        Cet assistant va configurer votre poste de travail en quelques étapes.
      </p>

      <Button onClick={onNext} className="gap-2 px-6">
        Démarrer la configuration
        <ArrowRight className="w-4 h-4" />
      </Button>
    </div>
  );
}
