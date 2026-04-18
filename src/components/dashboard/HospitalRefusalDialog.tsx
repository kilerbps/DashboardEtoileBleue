/**
 * HospitalRefusalDialog — Alerte persistante quand un hôpital refuse une affectation
 *
 * - Reste affiché jusqu'à fermeture explicite par l'opérateur
 * - Joue une notification sonore en boucle
 * - Affiche le motif du refus (hospital_notes)
 */

import { useEffect, useRef } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Building2, XCircle, AlertTriangle, Clock } from "lucide-react";
import { useCallSound } from "@/hooks/useCallSound";

interface HospitalRefusalDialogProps {
  open: boolean;
  structureName: string;
  reason: string | null;
  respondedAt?: string | null;
  onClose: () => void;
  onReassign?: () => void;
}

export function HospitalRefusalDialog({
  open,
  structureName,
  reason,
  respondedAt,
  onClose,
  onReassign,
}: HospitalRefusalDialogProps) {
  const { playNotification } = useCallSound();
  const intervalRef = useRef<number | null>(null);

  // Loop the notification sound while the dialog is open
  useEffect(() => {
    if (!open) {
      if (intervalRef.current !== null) {
        window.clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
      return;
    }

    // Play immediately, then every 3s
    void playNotification();
    intervalRef.current = window.setInterval(() => {
      void playNotification();
    }, 3000);

    return () => {
      if (intervalRef.current !== null) {
        window.clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
    };
  }, [open, playNotification]);

  const fmtTime = (iso?: string | null) => {
    if (!iso) return null;
    try {
      return new Date(iso).toLocaleString("fr-FR", {
        day: "2-digit", month: "2-digit", year: "numeric",
        hour: "2-digit", minute: "2-digit",
      });
    } catch {
      return null;
    }
  };

  return (
    <AlertDialog open={open}>
      <AlertDialogContent
        className="border-critical/40 bg-card max-w-lg"
        onEscapeKeyDown={(e) => e.preventDefault()}
      >
        <AlertDialogHeader>
          <div className="flex items-center gap-3 mb-2">
            <div className="w-10 h-10 rounded-full bg-critical/15 border border-critical/30 flex items-center justify-center animate-pulse">
              <XCircle className="w-5 h-5 text-critical" />
            </div>
            <div>
              <div className="text-[10px] uppercase tracking-wider text-critical font-bold">
                Affectation refusée
              </div>
              <AlertDialogTitle className="text-base text-foreground">
                {structureName} a refusé la prise en charge
              </AlertDialogTitle>
            </div>
          </div>

          <AlertDialogDescription asChild>
            <div className="space-y-3 text-foreground">
              <div className="bg-critical/5 border border-critical/20 p-3 rounded-sm">
                <div className="flex items-start gap-2">
                  <Building2 className="w-4 h-4 text-critical mt-0.5 shrink-0" />
                  <div className="flex-1 space-y-1.5">
                    <div className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">
                      Structure refusante
                    </div>
                    <div className="text-sm font-semibold text-foreground">{structureName}</div>
                  </div>
                </div>
              </div>

              <div className="bg-warning/5 border border-warning/20 p-3 rounded-sm">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-warning mt-0.5 shrink-0" />
                  <div className="flex-1 space-y-1.5">
                    <div className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">
                      Motif du refus
                    </div>
                    <div className="text-sm text-foreground whitespace-pre-wrap break-words">
                      {reason && reason.trim().length > 0
                        ? reason
                        : "Aucun motif précisé par l'hôpital."}
                    </div>
                  </div>
                </div>
              </div>

              {respondedAt && (
                <div className="flex items-center gap-1.5 text-[10px] text-muted-foreground">
                  <Clock className="w-3 h-3" />
                  Refus reçu le {fmtTime(respondedAt)}
                </div>
              )}

              <div className="text-[11px] text-muted-foreground italic border-t border-border pt-2">
                Action requise : sélectionnez une nouvelle structure pour ce patient.
              </div>
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>

        <AlertDialogFooter className="gap-2">
          <AlertDialogAction
            onClick={onClose}
            className="bg-muted text-foreground hover:bg-muted/80"
          >
            Fermer
          </AlertDialogAction>
          {onReassign && (
            <AlertDialogAction
              onClick={() => { onClose(); onReassign(); }}
              className="bg-critical text-foreground hover:bg-critical/90"
            >
              Réassigner une structure
            </AlertDialogAction>
          )}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
