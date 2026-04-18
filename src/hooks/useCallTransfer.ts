/**
 * =============================================================================
 * useCallTransfer — Transfert d'appels entre opérateurs
 * =============================================================================
 *
 * Gère le transfert sécurisé d'appels : l'appel reste en attente chez
 * l'expéditeur tant que le destinataire n'a pas explicitement accepté.
 * En cas de refus, l'expéditeur conserve l'appel.
 *
 * FLUX :
 * 1. Expéditeur → initiateTransfer() → INSERT call_transfers (status="pending")
 * 2. Destinataire → IncomingTransferOverlay s'affiche via Realtime
 * 3. Destinataire → acceptTransfer() → UPDATE status="accepted"
 *    OU rejectTransfer() → UPDATE status="rejected"
 * 4. Expéditeur reçoit la notification via Realtime → toast + fin de ligne
 *
 * DONNÉES CONTEXTUELLES :
 * Le champ `context_data` (jsonb) transporte les métadonnées de l'appel
 * (nom de l'appelant, type d'incident, priorité, identifiant de ligne)
 * pour que le destinataire puisse prendre une décision éclairée.
 *
 * @module useCallTransfer
 * =============================================================================
 */

import { useState, useEffect, useCallback, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useCallSound } from "@/hooks/useCallSound";
import { toast } from "sonner";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** Représentation d'un transfert d'appel */
export interface CallTransfer {
  id: string;
  from_operator_id: string;
  to_operator_id: string;
  call_id: string | null;
  incident_id: string | null;
  call_type: string;
  channel_name: string | null;
  /** "pending" | "accepted" | "rejected" | "cancelled" */
  status: string;
  transfer_notes: string | null;
  context_data: any;
  created_at: string;
  accepted_at: string | null;
  rejected_at: string | null;
}

// ---------------------------------------------------------------------------
// Hook
// ---------------------------------------------------------------------------

/**
 * Hook de gestion des transferts d'appels.
 *
 * @param myProfileId - ID du profil de l'opérateur courant
 * @returns État des transferts et fonctions de contrôle
 */
export function useCallTransfer(myProfileId: string | null) {
  const [incomingTransfer, setIncomingTransfer] = useState<CallTransfer | null>(null);
  const [pendingOutgoingTransfer, setPendingOutgoingTransfer] = useState<CallTransfer | null>(null);
  const transferRef = useRef<CallTransfer | null>(null);
  const { startRinging, stopRinging } = useCallSound();

  // Synchroniser la sonnerie avec l'état du transfert entrant
  useEffect(() => {
    transferRef.current = incomingTransfer;
    if (incomingTransfer) startRinging();
    else stopRinging();
  }, [incomingTransfer, startRinging, stopRinging]);

  useEffect(() => () => stopRinging(), [stopRinging]);

  // --- Écoute Realtime ---
  useEffect(() => {
    if (!myProfileId) return;

    const channel = supabase
      .channel(`call-transfers-all-${Date.now()}-${Math.random().toString(36).slice(2,7)}`)
      // Nouveau transfert entrant pour cet opérateur
      .on("postgres_changes", {
        event: "INSERT",
        schema: "public",
        table: "call_transfers",
        filter: `to_operator_id=eq.${myProfileId}`,
      }, (payload) => {
        const transfer = payload.new as CallTransfer;
        if (transfer.status === "pending") {
          setIncomingTransfer(transfer);
        }
      })
      // Mise à jour d'un transfert (acceptation/refus/annulation)
      .on("postgres_changes", {
        event: "UPDATE",
        schema: "public",
        table: "call_transfers",
      }, (payload) => {
        const transfer = payload.new as CallTransfer;

        // Le transfert entrant a été annulé par l'expéditeur
        if (transferRef.current?.id === transfer.id) {
          if (["cancelled", "rejected"].includes(transfer.status)) {
            setIncomingTransfer(null);
          }
        }

        // Réponse à un transfert sortant (pour l'expéditeur)
        if (transfer.from_operator_id === myProfileId) {
          if (transfer.status === "accepted") {
            setPendingOutgoingTransfer(null);
            toast.success("Transfert accepté — l'appel a été transféré");
          } else if (transfer.status === "rejected") {
            setPendingOutgoingTransfer(null);
            toast.warning("Transfert refusé — vous conservez l'appel");
          }
        }
      })
      .subscribe();

    return () => { supabase.removeChannel(channel); };
  }, [myProfileId]);

  // -------------------------------------------------------------------------
  // Actions
  // -------------------------------------------------------------------------

  /**
   * Initie un transfert vers un autre opérateur.
   * L'appel est mis en hold et le destinataire reçoit une notification.
   *
   * @param params.toOperatorId - ID du destinataire
   * @param params.callId       - ID de l'appel (référence)
   * @param params.callType     - "audio" ou "video"
   * @param params.channelName  - Canal Agora pour que le destinataire puisse rejoindre
   * @param params.notes        - Notes de transfert (contexte médical, etc.)
   * @param params.contextData  - Métadonnées (nom, priorité, type d'incident)
   */
  const initiateTransfer = useCallback(async (params: {
    toOperatorId: string;
    callId?: string;
    incidentId?: string;
    callType: string;
    channelName?: string;
    notes?: string;
    contextData?: any;
  }) => {
    if (!myProfileId) return null;

    const { data, error } = await supabase
      .from("call_transfers")
      .insert({
        from_operator_id: myProfileId,
        to_operator_id: params.toOperatorId,
        call_id: params.callId || null,
        incident_id: params.incidentId || null,
        call_type: params.callType,
        channel_name: params.channelName || null,
        status: "pending",
        transfer_notes: params.notes || null,
        context_data: params.contextData || {},
      })
      .select()
      .single();

    if (error) {
      console.error("[CallTransfer] Erreur lors du transfert :", error);
      toast.error("Erreur lors du transfert");
      return null;
    }

    setPendingOutgoingTransfer(data as CallTransfer);
    return data as CallTransfer;
  }, [myProfileId]);

  /**
   * Accepte un transfert entrant.
   * Retourne les données du transfert pour que le composant parent
   * puisse rejoindre le canal Agora correspondant.
   */
  const acceptTransfer = useCallback(async (transferId: string) => {
    stopRinging();
    await supabase.from("call_transfers").update({
      status: "accepted",
      accepted_at: new Date().toISOString(),
    }).eq("id", transferId);

    const transfer = transferRef.current;
    setIncomingTransfer(null);
    return transfer;
  }, [stopRinging]);

  /** Refuse un transfert entrant — l'expéditeur conserve l'appel */
  const rejectTransfer = useCallback(async (transferId: string) => {
    stopRinging();
    await supabase.from("call_transfers").update({
      status: "rejected",
      rejected_at: new Date().toISOString(),
    }).eq("id", transferId);
    setIncomingTransfer(null);
  }, [stopRinging]);

  return {
    /** Transfert entrant en attente d'acceptation */
    incomingTransfer,
    /** Transfert sortant en attente de réponse */
    pendingOutgoingTransfer,
    /** Initier un transfert */
    initiateTransfer,
    /** Accepter un transfert entrant */
    acceptTransfer,
    /** Refuser un transfert entrant */
    rejectTransfer,
  };
}
