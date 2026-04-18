/**
 * IncomingOperatorCallOverlay — Notification d'appel entrant d'un autre opérateur
 */

import { useState, useEffect } from "react";
import { Phone, PhoneOff, Video, User } from "lucide-react";
import { cn } from "@/lib/utils";
import type { IncomingOperatorCall } from "@/hooks/useOperatorCalls";

interface Props {
  call: IncomingOperatorCall;
  onAnswer: (callId: string, channelName: string, type: "audio" | "video") => void;
  onReject: (callId: string) => void;
}

export function IncomingOperatorCallOverlay({ call, onAnswer, onReject }: Props) {
  const [pulse, setPulse] = useState(true);

  useEffect(() => {
    const t = setInterval(() => setPulse(p => !p), 600);
    return () => clearInterval(t);
  }, []);

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 backdrop-blur-sm">
      <div className="bg-card border border-border rounded-xl shadow-2xl p-6 max-w-sm w-full mx-4 animate-in zoom-in-95 duration-300">
        {/* Avatar */}
        <div className="flex flex-col items-center mb-4">
          <div className={cn(
            "w-16 h-16 rounded-full bg-primary/10 flex items-center justify-center mb-3 transition-transform",
            pulse && "scale-110"
          )}>
            <User className="w-8 h-8 text-primary" />
          </div>
          <h3 className="text-sm font-semibold text-foreground">{call.caller_name || "Opérateur"}</h3>
          <p className="text-[10px] text-muted-foreground mt-0.5">
            Appel {call.call_type === "video" ? "vidéo" : "audio"} entrant
          </p>
          <div className="flex items-center gap-1 mt-2 text-[9px] text-warning font-medium">
            <span className="w-1.5 h-1.5 rounded-full bg-warning animate-pulse" />
            Sonnerie...
          </div>
        </div>

        {/* Actions */}
        <div className="flex gap-3">
          <button
            onClick={() => onReject(call.id)}
            className="flex-1 flex items-center justify-center gap-2 px-4 py-3 bg-critical/10 text-critical font-semibold text-xs rounded-lg hover:bg-critical/20 transition-colors"
          >
            <PhoneOff className="w-4 h-4" /> Refuser
          </button>
          <button
            onClick={() => onAnswer(call.id, call.channel_name, call.call_type as "audio" | "video")}
            className="flex-1 flex items-center justify-center gap-2 px-4 py-3 bg-success text-white font-semibold text-xs rounded-lg hover:bg-success/90 transition-colors animate-pulse"
          >
            {call.call_type === "video" ? <Video className="w-4 h-4" /> : <Phone className="w-4 h-4" />}
            Répondre
          </button>
        </div>
      </div>
    </div>
  );
}
