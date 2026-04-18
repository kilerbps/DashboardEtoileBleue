/**
 * IncomingTransferOverlay — Notification de transfert d'appel entrant
 * Affiche les détails du transfert avec notes et contexte
 */

import { useState, useEffect } from "react";
import { Phone, PhoneForwarded, X, User, FileText, AlertTriangle } from "lucide-react";
import { cn } from "@/lib/utils";
import { supabase } from "@/integrations/supabase/client";
import type { CallTransfer } from "@/hooks/useCallTransfer";

interface Props {
  transfer: CallTransfer;
  onAccept: (transferId: string) => void;
  onReject: (transferId: string) => void;
}

export function IncomingTransferOverlay({ transfer, onAccept, onReject }: Props) {
  const [pulse, setPulse] = useState(true);
  const [senderName, setSenderName] = useState<string>("Opérateur");

  useEffect(() => {
    const t = setInterval(() => setPulse(p => !p), 600);
    return () => clearInterval(t);
  }, []);

  // Fetch sender name from users_directory
  useEffect(() => {
    supabase.from("users_directory").select("first_name, last_name").eq("id", transfer.from_operator_id).single()
      .then(({ data }) => { if (data) setSenderName(`${data.first_name} ${data.last_name}`.trim()); });
  }, [transfer.from_operator_id]);

  const context = transfer.context_data || {};

  return (
    <div className="fixed inset-0 z-[65] flex items-center justify-center bg-black/50 backdrop-blur-sm">
      <div className="bg-card border border-border rounded-xl shadow-2xl p-6 max-w-md w-full mx-4 animate-in zoom-in-95 duration-300">
        {/* Header */}
        <div className="flex flex-col items-center mb-4">
          <div className={cn(
            "w-16 h-16 rounded-full bg-warning/10 flex items-center justify-center mb-3 transition-transform",
            pulse && "scale-110"
          )}>
            <PhoneForwarded className="w-8 h-8 text-warning" />
          </div>
          <h3 className="text-sm font-semibold text-foreground">Transfert d'appel</h3>
          <p className="text-xs text-muted-foreground mt-1">
            <span className="font-medium text-foreground">{senderName}</span> vous transfère un appel
          </p>
        </div>

        {/* Context details */}
        <div className="space-y-2 mb-4 p-3 bg-muted/50 rounded-lg border border-border">
          {context.callerName && (
            <div className="flex items-center gap-2 text-xs">
              <User className="w-3.5 h-3.5 text-muted-foreground" />
              <span className="text-muted-foreground">Appelant:</span>
              <span className="text-foreground font-medium">{context.callerName}</span>
            </div>
          )}
          {context.incidentType && (
            <div className="flex items-center gap-2 text-xs">
              <AlertTriangle className="w-3.5 h-3.5 text-muted-foreground" />
              <span className="text-muted-foreground">Type:</span>
              <span className="text-foreground font-medium">{context.incidentType}</span>
            </div>
          )}
          {context.priority && (
            <div className="flex items-center gap-2 text-xs">
              <span className="text-muted-foreground">Priorité:</span>
              <span className={cn(
                "text-xs font-medium px-1.5 py-0.5 rounded",
                context.priority === "critical" ? "bg-critical/10 text-critical" :
                context.priority === "high" ? "bg-warning/10 text-warning" :
                "bg-primary/10 text-primary"
              )}>{context.priority}</span>
            </div>
          )}
          {transfer.transfer_notes && (
            <div className="flex items-start gap-2 text-xs mt-2 pt-2 border-t border-border">
              <FileText className="w-3.5 h-3.5 text-muted-foreground mt-0.5" />
              <div>
                <span className="text-muted-foreground block mb-0.5">Notes:</span>
                <span className="text-foreground">{transfer.transfer_notes}</span>
              </div>
            </div>
          )}
        </div>

        {/* Actions */}
        <div className="flex gap-3">
          <button
            onClick={() => onReject(transfer.id)}
            className="flex-1 flex items-center justify-center gap-2 px-4 py-3 bg-critical/10 text-critical font-semibold text-xs rounded-lg hover:bg-critical/20 transition-colors"
          >
            <X className="w-4 h-4" /> Refuser
          </button>
          <button
            onClick={() => onAccept(transfer.id)}
            className="flex-1 flex items-center justify-center gap-2 px-4 py-3 bg-success text-white font-semibold text-xs rounded-lg hover:bg-success/90 transition-colors animate-pulse"
          >
            <Phone className="w-4 h-4" /> Accepter
          </button>
        </div>
      </div>
    </div>
  );
}
