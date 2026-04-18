/**
 * =============================================================================
 * useOperatorCalls — Gestion des appels audio/vidéo entre opérateurs
 * =============================================================================
 *
 * Ce hook gère la signalisation des appels inter-opérateurs via la table
 * `operator_calls` en temps réel (Supabase Realtime). Il ne pilote PAS
 * directement Agora — il ne fait que gérer les états de signalisation
 * (ringing → active → ended). La connexion Agora est déclenchée par
 * le composant parent (Index.tsx) lorsque le statut passe à "active".
 *
 * FLUX APPELANT :
 * 1. callOperator() → INSERT operator_calls (status="ringing")
 * 2. Écoute UPDATE → quand status="active" → déclencher Agora (Index.tsx)
 * 3. endCall() / cancelOutgoingCall() → UPDATE status="ended"/"cancelled"
 *
 * FLUX APPELÉ :
 * 1. Écoute INSERT → IncomingOperatorCallOverlay s'affiche
 * 2. answerCall() → UPDATE status="active" + met à jour le profil
 * 3. endCall() → UPDATE status="ended"
 *
 * @module useOperatorCalls
 * =============================================================================
 */

import { useState, useEffect, useCallback, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useCallSound } from "@/hooks/useCallSound";

// ---------------------------------------------------------------------------
// Types publics
// ---------------------------------------------------------------------------

/** Appel entrant provenant d'un autre opérateur */
export interface IncomingOperatorCall {
  id: string;
  caller_profile_id: string;
  callee_profile_id: string;
  channel_name: string;
  call_type: string;
  status: string;
  caller_name: string | null;
  started_at: string;
}

/** Appel sortant vers un autre opérateur (vue de l'appelant) */
export interface OutgoingOperatorCall {
  id: string;
  callee_profile_id: string;
  channel_name: string;
  call_type: string;
  /** "ringing" | "active" | "ended" | "rejected" | "cancelled" */
  status: string;
  callee_name: string;
  started_at: string;
}

// ---------------------------------------------------------------------------
// Hook
// ---------------------------------------------------------------------------

/**
 * Hook de gestion des appels inter-opérateurs.
 *
 * @param myProfileId - ID du profil de l'opérateur courant (null si non connecté)
 * @returns État des appels entrants/sortants et fonctions de contrôle
 *
 * @example
 * ```tsx
 * const { incomingCall, outgoingCall, callOperator, answerCall } = useOperatorCalls(profileId);
 *
 * // Appeler un collègue
 * await callOperator(targetId, "Mon nom", "audio", "Nom collègue");
 *
 * // Répondre à un appel
 * await answerCall(incomingCall.id);
 * ```
 */
export function useOperatorCalls(myProfileId: string | null) {
  const [incomingCall, setIncomingCall] = useState<IncomingOperatorCall | null>(null);
  const [outgoingCall, setOutgoingCall] = useState<OutgoingOperatorCall | null>(null);

  /** Refs pour accéder à l'état dans les callbacks asynchrones */
  const incomingCallRef = useRef<IncomingOperatorCall | null>(null);
  const outgoingCallRef = useRef<OutgoingOperatorCall | null>(null);

  const { startRinging, stopRinging } = useCallSound();

  // --- Synchronisation sonnerie ↔ état (UNIQUEMENT appels entrants) ---
  useEffect(() => {
    incomingCallRef.current = incomingCall;
    if (incomingCall) { startRinging(); }
    else stopRinging();
  }, [incomingCall, startRinging, stopRinging]);

  useEffect(() => {
    outgoingCallRef.current = outgoingCall;
  }, [outgoingCall]);

  useEffect(() => {
    return () => stopRinging();
  }, [stopRinging]);

  // --- Récupération initiale des appels en cours au chargement ---
  useEffect(() => {
    if (!myProfileId) return;
    let cancelled = false;

    const fetchPendingCalls = async () => {
      // Chercher un appel entrant déjà en "ringing" pour cet opérateur
      const { data } = await supabase
        .from("operator_calls")
        .select("*")
        .eq("callee_profile_id", myProfileId)
        .eq("status", "ringing")
        .order("started_at", { ascending: false })
        .limit(1);

      if (!cancelled && data && data.length > 0) {
        const call = data[0] as IncomingOperatorCall;
        // Ne pas écraser un appel déjà affiché
        if (!incomingCallRef.current) {
          setIncomingCall(call);
        }
      }
    };

    fetchPendingCalls();
    return () => { cancelled = true; };
  }, [myProfileId]);

  // --- Écoute Realtime ---
  useEffect(() => {
    if (!myProfileId) return;

    const channel = supabase
      .channel(`operator-calls-incoming-${Date.now()}-${Math.random().toString(36).slice(2,7)}`)
      // Nouvel appel entrant pour cet opérateur
      .on("postgres_changes", {
        event: "INSERT",
        schema: "public",
        table: "operator_calls",
        filter: `callee_profile_id=eq.${myProfileId}`,
      }, (payload) => {
        const call = payload.new as IncomingOperatorCall;
        if (call.status === "ringing") {
          setIncomingCall(call);
        }
      })
      // Mise à jour d'un appel (réponse, fin, rejet)
      .on("postgres_changes", {
        event: "UPDATE",
        schema: "public",
        table: "operator_calls",
      }, (payload) => {
        const call = payload.new as any;

        // L'appel entrant a changé d'état
        const currentIncoming = incomingCallRef.current;
        if (currentIncoming?.id === call.id &&
            ["ended", "cancelled", "rejected", "active"].includes(call.status)) {
          setIncomingCall(null);
        }

        // L'appel sortant a changé d'état (l'appelé a répondu/refusé)
        const currentOutgoing = outgoingCallRef.current;
        if (currentOutgoing?.id === call.id) {
          if (call.status === "active") {
            setOutgoingCall(prev => prev ? { ...prev, status: "active" } : null);
          } else if (["ended", "rejected", "cancelled"].includes(call.status)) {
            setOutgoingCall(null);
            stopRinging();
          }
        }
      })
      .subscribe();

    return () => { supabase.removeChannel(channel); };
  }, [myProfileId, stopRinging]);

  // -------------------------------------------------------------------------
  // Actions
  // -------------------------------------------------------------------------

  /**
   * Initie un appel vers un autre opérateur.
   * Crée une entrée dans `operator_calls` avec status="ringing".
   * Ne rejoint PAS Agora — l'appelant attend que l'appelé décroche.
   *
   * @param calleeProfileId - ID du profil de l'opérateur à appeler
   * @param callerName      - Nom de l'appelant (affiché chez l'appelé)
   * @param type            - Type d'appel : "audio" ou "video"
   * @param calleeName      - Nom de l'appelé (affiché chez l'appelant)
   * @returns L'enregistrement créé, ou null en cas d'erreur
   */
  const callOperator = useCallback(async (
    calleeProfileId: string,
    callerName: string,
    type: "audio" | "video" = "audio",
    calleeName: string = "Opérateur"
  ) => {
    if (!myProfileId) return null;

    // Générer un nom de canal unique basé sur les IDs des participants
    const channelName = `op-${myProfileId.slice(0, 8)}-${calleeProfileId.slice(0, 8)}-${Date.now()}`;

    const { data, error } = await supabase
      .from("operator_calls")
      .insert({
        caller_profile_id: myProfileId,
        callee_profile_id: calleeProfileId,
        channel_name: channelName,
        call_type: type,
        status: "ringing",
        caller_name: callerName,
      })
      .select()
      .single();

    if (error) {
      console.error("[OperatorCalls] Erreur lors de l'initiation :", error);
      return null;
    }

    const outgoing: OutgoingOperatorCall = {
      id: data.id,
      callee_profile_id: calleeProfileId,
      channel_name: data.channel_name,
      call_type: type,
      status: "ringing",
      callee_name: calleeName,
      started_at: data.started_at,
    };

    setOutgoingCall(outgoing);
    // Ne PAS appeler startRinging() ici — l'appelant entend uniquement le dial tone via OutgoingCallOverlay

    return data as IncomingOperatorCall;
  }, [myProfileId, startRinging]);

  /**
   * Répond à un appel entrant — met à jour le statut à "active".
   * Le composant parent détecte le changement et déclenche la connexion Agora.
   */
  const answerCall = useCallback(async (callId: string) => {
    stopRinging();
    await supabase.from("operator_calls").update({
      status: "active",
      answered_at: new Date().toISOString(),
    }).eq("id", callId);

    // Marquer l'opérateur comme "en appel" dans users_directory
    if (myProfileId) {
      await supabase.from("users_directory").update({
        is_on_call: true,
        active_call_id: callId,
      } as any).eq("id", myProfileId);
    }

    setIncomingCall(null);
  }, [myProfileId, stopRinging]);

  /**
   * Termine un appel (utilisable par l'appelant comme l'appelé).
   * Met à jour le statut et réinitialise le profil de l'opérateur.
   */
  const endCall = useCallback(async (callId: string) => {
    stopRinging();
    await supabase.from("operator_calls").update({
      status: "ended",
      ended_at: new Date().toISOString(),
    }).eq("id", callId);

    if (myProfileId) {
      await supabase.from("users_directory").update({
        is_on_call: false,
        active_call_id: null,
      } as any).eq("id", myProfileId);
    }

    if (incomingCallRef.current?.id === callId) setIncomingCall(null);
    if (outgoingCallRef.current?.id === callId) setOutgoingCall(null);
  }, [myProfileId, stopRinging]);

  /** Annule un appel sortant avant que l'appelé ne décroche */
  const cancelOutgoingCall = useCallback(async () => {
    const call = outgoingCallRef.current;
    if (!call) return;

    stopRinging();
    await supabase.from("operator_calls").update({
      status: "cancelled",
      ended_at: new Date().toISOString(),
    }).eq("id", call.id);

    setOutgoingCall(null);
  }, [stopRinging]);

  /** Refuse un appel entrant */
  const rejectCall = useCallback(async (callId: string) => {
    stopRinging();
    await supabase.from("operator_calls").update({
      status: "rejected",
      ended_at: new Date().toISOString(),
    }).eq("id", callId);

    setIncomingCall(null);
  }, [stopRinging]);

  return {
    /** Appel entrant en cours (null si aucun) */
    incomingCall,
    /** Appel sortant en cours (null si aucun) */
    outgoingCall,
    /** Initier un appel vers un opérateur */
    callOperator,
    /** Répondre à un appel entrant */
    answerCall,
    /** Terminer un appel */
    endCall,
    /** Annuler un appel sortant */
    cancelOutgoingCall,
    /** Refuser un appel entrant */
    rejectCall,
  };
}
