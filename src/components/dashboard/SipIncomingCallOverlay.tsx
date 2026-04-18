/**
 * SipIncomingCallOverlay — Notification d'appel SIP entrant depuis le PBX
 *
 * S'intègre avec useCallSound pour la sonnerie.
 * Affiche le numéro de l'appelant et les boutons Accepter/Refuser.
 */

import { useState, useEffect } from "react";
import { Phone, PhoneOff } from "lucide-react";
import { cn } from "@/lib/utils";
import { useSip } from "@/contexts/SipContext";
import { useCallSound } from "@/hooks/useCallSound";

export function SipIncomingCallOverlay() {
  const { incomingCall, answerCall, rejectCall } = useSip();
  const { startRinging, stopRinging } = useCallSound();
  const [pulse, setPulse] = useState(true);

  // Ring while incoming call is present
  useEffect(() => {
    if (incomingCall) {
      startRinging("high", "call_center");
    } else {
      stopRinging();
    }
  }, [incomingCall, startRinging, stopRinging]);

  useEffect(() => {
    if (!incomingCall) return;
    const t = setInterval(() => setPulse(p => !p), 600);
    return () => clearInterval(t);
  }, [incomingCall]);

  if (!incomingCall) return null;

  const handleAnswer = () => {
    stopRinging();
    answerCall();
  };

  const handleReject = () => {
    stopRinging();
    rejectCall();
  };

  return (
    <div className="fixed inset-0 z-[65] flex items-center justify-center bg-black/50 backdrop-blur-sm">
      <div className="bg-card border border-border rounded-xl shadow-2xl p-6 max-w-sm w-full mx-4 animate-in zoom-in-95 duration-300">
        {/* Caller info */}
        <div className="flex flex-col items-center mb-5">
          <div className={cn(
            "w-16 h-16 rounded-full bg-primary/10 flex items-center justify-center mb-3 transition-transform",
            pulse && "scale-110"
          )}>
            <Phone className="w-8 h-8 text-primary" />
          </div>
          <div className="text-center">
            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-accent/50 text-[9px] font-semibold text-accent-foreground uppercase tracking-wider mb-2">
              📞 Appel PBX
            </span>
            <h3 className="text-sm font-semibold text-foreground mt-1">
              {incomingCall.callerDisplay}
            </h3>
            <p className="text-[11px] text-muted-foreground mt-0.5">
              {incomingCall.callerNumber}
            </p>
          </div>
          <div className="flex items-center gap-1 mt-3 text-[9px] text-warning font-medium">
            <span className="w-1.5 h-1.5 rounded-full bg-warning animate-pulse" />
            Sonnerie...
          </div>
        </div>

        {/* Actions */}
        <div className="flex gap-3">
          <button
            onClick={handleReject}
            className="flex-1 flex items-center justify-center gap-2 px-4 py-3 bg-destructive/10 text-destructive font-semibold text-xs rounded-lg hover:bg-destructive/20 transition-colors"
          >
            <PhoneOff className="w-4 h-4" /> Refuser
          </button>
          <button
            onClick={handleAnswer}
            className="flex-1 flex items-center justify-center gap-2 px-4 py-3 bg-success text-success-foreground font-semibold text-xs rounded-lg hover:bg-success/90 transition-colors animate-pulse"
          >
            <Phone className="w-4 h-4" /> Décrocher
          </button>
        </div>
      </div>
    </div>
  );
}
