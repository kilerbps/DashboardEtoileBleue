/**
 * ============================================================================
 * OutgoingCallOverlay — Écran de sonnerie pour un appel sortant vers un opérateur
 * ============================================================================
 *
 * Affiché quand l'opérateur appelle un collègue et attend que celui-ci décroche.
 * L'appel Agora n'est PAS encore initialisé à ce stade — seule la signalisation
 * Supabase Realtime est active (table operator_calls, status="ringing").
 *
 * Quand le destinataire décroche (status→"active"), cet overlay disparaît
 * et le flux Agora est alors connecté (voir Index.tsx useEffect).
 * ============================================================================
 */

import { useState, useEffect } from "react";
import { Phone, PhoneOff, User, Video } from "lucide-react";
import { cn } from "@/lib/utils";
import type { OutgoingOperatorCall } from "@/hooks/useOperatorCalls";
import { useCallSound } from "@/hooks/useCallSound";

interface Props {
  call: OutgoingOperatorCall;
  onCancel: () => void;
}

export function OutgoingCallOverlay({ call, onCancel }: Props) {
  const [elapsed, setElapsed] = useState(0);
  const [pulse, setPulse] = useState(true);
  const { startDialTone, stopDialTone } = useCallSound();

  useEffect(() => {
    startDialTone();
    return () => stopDialTone();
  }, [startDialTone, stopDialTone]);

  useEffect(() => {
    const t = setInterval(() => setElapsed(e => e + 1), 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    const t = setInterval(() => setPulse(p => !p), 800);
    return () => clearInterval(t);
  }, []);

  const fmt = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 backdrop-blur-sm">
      <div className="bg-card border border-border rounded-xl shadow-2xl p-8 max-w-sm w-full mx-4 animate-in zoom-in-95 duration-300">
        <div className="flex flex-col items-center">
          {/* Pulsing avatar */}
          <div className="relative mb-4">
            <div className={cn(
              "w-20 h-20 rounded-full bg-primary/10 flex items-center justify-center transition-transform duration-500",
              pulse && "scale-110"
            )}>
              <User className="w-10 h-10 text-primary" />
            </div>
            <div className="absolute inset-0 rounded-full border-2 border-primary/30 animate-ping" />
          </div>

          <h3 className="text-base font-semibold text-foreground">{call.callee_name}</h3>
          <p className="text-xs text-muted-foreground mt-1">
            Appel {call.call_type === "video" ? "vidéo" : "audio"} sortant
          </p>

          {/* Ringing indicator */}
          <div className="flex items-center gap-2 mt-3">
            <div className="flex gap-1">
              {[0, 1, 2].map(i => (
                <span
                  key={i}
                  className="w-2 h-2 rounded-full bg-warning animate-bounce"
                  style={{ animationDelay: `${i * 200}ms` }}
                />
              ))}
            </div>
            <span className="text-xs text-warning font-medium">Sonnerie en cours...</span>
          </div>

          <span className="text-xs text-muted-foreground font-mono mt-2">{fmt(elapsed)}</span>

          {/* Cancel button */}
          <button
            onClick={onCancel}
            className="mt-6 flex items-center gap-2 px-6 py-3 bg-critical text-white font-semibold text-sm rounded-lg hover:bg-critical/90 transition-colors"
          >
            <PhoneOff className="w-4 h-4" /> Annuler l'appel
          </button>
        </div>
      </div>
    </div>
  );
}
