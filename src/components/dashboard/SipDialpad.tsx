/**
 * SipDialpad — Pavé numérique pour appels sortants via PBX (IP to Mobile)
 */

import { useState } from "react";
import { Phone, Delete, X } from "lucide-react";
import { useSip } from "@/contexts/SipContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

const KEYS = [
  ["1", "2", "3"],
  ["4", "5", "6"],
  ["7", "8", "9"],
  ["*", "0", "#"],
];

interface Props {
  /** Pre-fill the number (e.g. from incident callback) */
  initialNumber?: string;
  /** Optional display name for the callee */
  callerName?: string;
  onClose?: () => void;
}

export function SipDialpad({ initialNumber = "", callerName, onClose }: Props) {
  const { makeCall, registrationState, activeCall } = useSip();
  const [number, setNumber] = useState(initialNumber);
  const [calling, setCalling] = useState(false);

  const isRegistered = registrationState === "registered";
  const hasActiveCall = !!activeCall;

  const handleKeyPress = (key: string) => {
    setNumber(prev => prev + key);
  };

  const handleBackspace = () => {
    setNumber(prev => prev.slice(0, -1));
  };

  const handleCall = async () => {
    if (!number.trim()) {
      toast.error("Entrez un numéro de téléphone");
      return;
    }
    if (!isRegistered) {
      toast.error("Non connecté au PBX — vérifiez la configuration SIP");
      return;
    }
    if (hasActiveCall) {
      toast.error("Un appel est déjà en cours");
      return;
    }

    setCalling(true);
    try {
      await makeCall(number.trim(), callerName);
    } catch (err: any) {
      toast.error(`Erreur: ${err.message}`);
    } finally {
      setCalling(false);
    }
  };

  return (
    <div className="space-y-3">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Phone className="w-4 h-4 text-primary" />
          <span className="text-xs font-bold text-foreground uppercase tracking-wide">
            Appel sortant PBX
          </span>
        </div>
        {onClose && (
          <Button variant="ghost" size="sm" onClick={onClose} className="h-6 w-6 p-0">
            <X className="w-3.5 h-3.5" />
          </Button>
        )}
      </div>

      {/* Status */}
      {!isRegistered && (
        <div className="p-2 rounded border border-warning/30 bg-warning/5">
          <p className="text-[10px] text-warning">Non enregistré sur le PBX. Activez la téléphonie SIP.</p>
        </div>
      )}

      {/* Number input */}
      <Input
        value={number}
        onChange={e => setNumber(e.target.value)}
        placeholder="081XXXXXXX ou +243..."
        className="h-10 text-center text-lg font-mono tracking-wider"
      />

      {/* Dialpad grid */}
      <div className="grid grid-cols-3 gap-1.5">
        {KEYS.flat().map(key => (
          <button
            key={key}
            onClick={() => handleKeyPress(key)}
            className={cn(
              "h-10 rounded-lg text-sm font-semibold text-foreground",
              "bg-accent/30 hover:bg-accent/60 active:bg-accent transition-colors",
              "border border-border/50"
            )}
          >
            {key}
          </button>
        ))}
      </div>

      {/* Action row */}
      <div className="flex gap-2">
        <Button
          variant="outline"
          size="sm"
          onClick={handleBackspace}
          disabled={!number}
          className="h-9 flex-1 text-xs gap-1"
        >
          <Delete className="w-3.5 h-3.5" />
          Effacer
        </Button>
        <Button
          size="sm"
          onClick={handleCall}
          disabled={!number.trim() || !isRegistered || hasActiveCall || calling}
          className="h-9 flex-[2] text-xs gap-1.5 bg-success hover:bg-success/90 text-success-foreground"
        >
          <Phone className="w-3.5 h-3.5" />
          {calling ? "Appel en cours..." : "Appeler"}
        </Button>
      </div>
    </div>
  );
}
