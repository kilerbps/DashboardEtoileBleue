/**
 * KPIStrip — Bande de KPIs depuis la base de données (temps réel)
 */

import { useKPIs } from "@/hooks/useSupabaseData";
import { Activity, Clock, Truck, PhoneCall, CheckCircle, AlertTriangle, Building2 } from "lucide-react";
import { InfoTip } from "@/components/ui/info-tip";

export function KPIStrip() {
  const kpiData = useKPIs();

  const kpis = [
    { label: "Interventions Actives", value: kpiData.activeInterventions, icon: Activity, color: "text-primary", tip: "Nombre d'interventions en cours sur le terrain." },
    { label: "Appels en Attente", value: kpiData.pendingCalls, icon: PhoneCall, color: "text-warning", tip: "Appels SOS en file d'attente (statut 'waiting')." },
    { label: "Temps Réponse Moy.", value: `${kpiData.avgResponseTime} min`, icon: Clock, color: "text-foreground", tip: "Durée moyenne entre dispatch et arrivée sur lieu (données réelles)." },
    { label: "Flotte Disponible", value: `${kpiData.fleetAvailability}%`, icon: Truck, color: "text-success", tip: "Pourcentage de véhicules prêts au déploiement." },
    { label: "Taux Résolution", value: `${kpiData.resolvedRate}%`, icon: CheckCircle, color: "text-success", tip: "Pourcentage d'interventions clôturées avec succès." },
    { label: "Taux Abandon", value: `${kpiData.abandonedRate}%`, icon: AlertTriangle, color: "text-critical", tip: "Pourcentage d'appels non aboutis." },
    { label: "Structures Connectées", value: `${kpiData.structuresWithAccess}/${kpiData.totalStructures}`, icon: Building2, color: "text-medical", tip: "Structures avec accès générés / total." },
  ];

  return (
    <div className="h-10 border-b border-border flex items-center px-4 gap-5 bg-card flex-shrink-0 overflow-x-auto">
      {kpis.map((kpi, i) => {
        const Icon = kpi.icon;
        return (
          <div key={i} className="flex items-center gap-1 flex-shrink-0">
            <Icon className={`w-3 h-3 ${kpi.color}`} />
            <div className="flex items-baseline gap-0.5">
              <span className={`text-[12px] font-semibold tabular-nums ${kpi.color}`}>{kpi.value}</span>
              <span className="text-[10px] text-muted-foreground uppercase tracking-wide">{kpi.label}</span>
              <InfoTip content={kpi.tip} side="bottom" />
            </div>
            {i < kpis.length - 1 && <div className="w-px h-2.5 bg-border ml-2" />}
          </div>
        );
      })}
    </div>
  );
}
