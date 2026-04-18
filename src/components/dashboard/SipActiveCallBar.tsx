/**
 * SipActiveCallBar — Barre d'appel SIP actif affichée en haut du dashboard
 * + Panneau de prise d'appel PBX intégré pour les numéros inconnus
 */

import { useState } from "react";
import { Phone, PhoneOff, Clock, ClipboardList, ChevronDown, ChevronUp } from "lucide-react";
import { useSip } from "@/contexts/SipContext";
import { Button } from "@/components/ui/button";
import { PbxCallIntakeForm } from "./PbxCallIntakeForm";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

function formatDuration(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
}

export function SipActiveCallBar() {
  const { activeCall, callDuration, hangupCall } = useSip();
  const [showIntakeForm, setShowIntakeForm] = useState(false);

  if (!activeCall) return null;

  const handleLocationFound = async (lat: number, lng: number, label: string) => {
    // Update incident with Cell ID location
    if (activeCall.incidentId) {
      await supabase
        .from("incidents")
        .update({
          location_lat: lat,
          location_lng: lng,
          location_address: label,
          updated_at: new Date().toISOString(),
        })
        .eq("id", activeCall.incidentId);
      toast.success("Position Cell ID appliquée à l'incident");
    }
  };

  return (
    <div className="border-b border-success/30">
      {/* Main bar */}
      <div className="flex items-center gap-3 px-3 py-2 bg-success/10">
        <div className="relative flex-shrink-0">
          <Phone className="w-4 h-4 text-success" />
          <span className="absolute -top-1 -right-1 flex h-2 w-2">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-success opacity-75" />
            <span className="relative inline-flex rounded-full h-2 w-2 bg-success" />
          </span>
        </div>

        <div className="flex items-center gap-3 flex-1 min-w-0">
        <span className="text-xs font-bold text-success uppercase tracking-wide">
          {activeCall.id.startsWith("sip-out") ? "Appel PBX sortant" : "Appel PBX actif"}
        </span>
          <span className="h-3 w-px bg-border" />
          <span className="text-xs font-medium text-foreground truncate">
            {activeCall.callerDisplay} ({activeCall.callerNumber})
          </span>
          <span className="h-3 w-px bg-border" />
          <div className="flex items-center gap-1 text-muted-foreground">
            <Clock className="w-3 h-3" />
            <span className="text-[10px] font-mono font-medium tabular-nums">
              {formatDuration(callDuration)}
            </span>
          </div>
        </div>

        {/* Toggle intake form button */}
        <Button
          size="sm"
          variant="outline"
          onClick={() => setShowIntakeForm(!showIntakeForm)}
          className="h-7 text-[10px] gap-1 border-warning/50 text-warning hover:bg-warning/10"
        >
          <ClipboardList className="w-3 h-3" />
          Prise d'appel
          {showIntakeForm ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
        </Button>

        <Button
          size="sm"
          variant="destructive"
          onClick={hangupCall}
          className="h-7 text-[10px] gap-1"
        >
          <PhoneOff className="w-3 h-3" />
          Raccrocher
        </Button>
      </div>

      {/* Intake form panel (collapsible) */}
      {showIntakeForm && (
        <div className="border-t border-border bg-card/50 p-3 max-w-lg mx-auto">
          <PbxCallIntakeForm
            callerNumber={activeCall.callerNumber}
            callerDisplay={activeCall.callerDisplay}
            incidentId={activeCall.incidentId}
            callHistoryId={activeCall.callHistoryId}
            onLocationFound={handleLocationFound}
            onClose={() => setShowIntakeForm(false)}
          />
        </div>
      )}
    </div>
  );
}
