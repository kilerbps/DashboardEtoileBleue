/**
 * SpecializedRadiusControl — Toggle par type d'unité pour rayons spécialisés
 * Permet d'activer/désactiver des cercles de couverture par type
 */

import { Shield, Flame, HeartPulse } from "lucide-react";
import { cn } from "@/lib/utils";

export interface SpecializedRadii {
  medical: boolean;
  police: boolean;
  pompier: boolean;
}

interface SpecializedRadiusControlProps {
  radii: SpecializedRadii;
  onToggle: (type: keyof SpecializedRadii) => void;
  visible: boolean;
  className?: string;
}

const TYPES: Array<{ key: keyof SpecializedRadii; label: string; icon: typeof Shield; color: string; activeColor: string; activeBg: string }> = [
  { key: "medical", label: "Médical", icon: HeartPulse, color: "text-muted-foreground", activeColor: "text-medical", activeBg: "bg-medical/15 border-medical/40" },
  { key: "police", label: "Police", icon: Shield, color: "text-muted-foreground", activeColor: "text-police", activeBg: "bg-police/15 border-police/40" },
  { key: "pompier", label: "Pompier", icon: Flame, color: "text-muted-foreground", activeColor: "text-pompier", activeBg: "bg-pompier/15 border-pompier/40" },
];

export function SpecializedRadiusControl({ radii, onToggle, visible, className }: SpecializedRadiusControlProps) {
  if (!visible) return null;

  return (
    <div className={cn(
      "absolute bottom-4 right-14 z-20 bg-card/95 backdrop-blur-md border border-border rounded-lg shadow-xl p-2 transition-all duration-500 animate-fade-in",
      className,
    )}>
      <div className="text-[7px] uppercase tracking-widest text-muted-foreground font-semibold mb-1.5 px-1">
        Rayons spécialisés
      </div>
      <div className="flex gap-1">
        {TYPES.map(({ key, label, icon: Icon, color, activeColor, activeBg }) => {
          const active = radii[key];
          return (
            <button
              key={key}
              onClick={() => onToggle(key)}
              className={cn(
                "flex flex-col items-center gap-0.5 px-2 py-1.5 rounded-md border transition-all duration-200",
                active
                  ? activeBg
                  : "border-border hover:bg-accent/50",
              )}
            >
              <Icon className={cn("w-3.5 h-3.5 transition-colors", active ? activeColor : color)} />
              <span className={cn("text-[8px] font-medium transition-colors", active ? activeColor : "text-muted-foreground")}>
                {label}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
