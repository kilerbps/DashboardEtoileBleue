import { User, Badge, Headphones } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";

export function OperatorConfigStep() {
  const { operator } = useAuth();

  const fields = [
    { icon: User, label: "Opérateur", value: operator ? `${operator.firstName} ${operator.lastName}` : "Opérateur PABX" },
    { icon: Badge, label: "Rôle", value: operator?.role || "operateur" },
    { icon: Headphones, label: "Poste", value: operator?.poste || `Poste #${String(Math.floor(Math.random() * 20 + 1)).padStart(2, "0")}` },
  ];

  return (
    <div className="w-full max-w-md mx-auto space-y-6 animate-fade-in">
      <div className="text-center space-y-2">
        <h2 className="text-lg font-semibold text-foreground">Configuration opérateur</h2>
        <p className="text-sm text-muted-foreground">
          Vérifiez les informations de votre poste
        </p>
      </div>

      <div className="space-y-3">
        {fields.map((f, i) => {
          const Icon = f.icon;
          return (
            <div
              key={i}
              className="flex items-center gap-3 px-4 py-3 rounded-lg border border-border bg-muted/20"
            >
              <Icon className="w-4 h-4 text-muted-foreground shrink-0" />
              <div className="flex-1 min-w-0">
                <p className="text-xs text-muted-foreground uppercase tracking-wider">{f.label}</p>
                <p className="text-sm text-foreground font-medium">{f.value}</p>
              </div>
            </div>
          );
        })}
      </div>

      <p className="text-center text-xs text-muted-foreground">
        Ces paramètres sont définis par l'administrateur système.
      </p>
    </div>
  );
}
