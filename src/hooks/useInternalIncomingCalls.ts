/**
 * ============================================================================
 * useInternalIncomingCalls — Détection des appels internes depuis le mobile
 * ============================================================================
 *
 * Gère PLUSIEURS appels simultanés (tableau) avec enrichissement du rôle
 * de l'appelant via lookup dans users_directory.
 *
 * L'alerte sonne chez TOUS les opérateurs call_center simultanément.
 * Le premier qui décroche renseigne son propre ID dans `operator_id`
 * et passe le status à `active`, ce qui dismiss l'overlay chez les autres.
 *
 * Fonctionnalités :
 * - Son différencié par rôle (citoyen=sirène, secouriste=bip, hôpital=doux)
 * - Timeout 45s auto-missed côté client
 * ============================================================================
 */

import { useState, useEffect, useCallback, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useCallSound } from "@/hooks/useCallSound";

export type CallerRole = "citoyen" | "secouriste" | "hopital" | "call_center" | "volontaire" | "superviseur" | "admin" | "unknown";

export interface InternalIncomingCall {
  id: string;
  channel_name: string;
  caller_name: string | null;
  caller_phone: string | null;
  call_type: string;
  has_video: boolean;
  started_at: string;
  caller_lat: number | null;
  caller_lng: number | null;
  operator_id: string | null;
  /** Role of the caller from users_directory */
  caller_role: CallerRole;
}

// Role priority for sound selection (lower = more critical)
const ROLE_PRIORITY: Record<string, number> = {
  citoyen: 0,
  secouriste: 1,
  volontaire: 2,
  hopital: 3,
  call_center: 4,
  superviseur: 5,
  admin: 6,
  unknown: 7,
};

function getMostCriticalRole(calls: InternalIncomingCall[]): CallerRole {
  if (calls.length === 0) return "unknown";
  let best: CallerRole = "unknown";
  let bestPrio = 999;
  for (const c of calls) {
    const p = ROLE_PRIORITY[c.caller_role] ?? 7;
    if (p < bestPrio) {
      bestPrio = p;
      best = c.caller_role;
    }
  }
  return best;
}

/** Lookup caller role from users_directory via citizen_id or role field */
async function resolveCallerRole(call: any): Promise<CallerRole> {
  if (call.role) return call.role as CallerRole;

  if (call.citizen_id) {
    const { data } = await supabase
      .from("users_directory")
      .select("role")
      .eq("auth_user_id", call.citizen_id)
      .limit(1)
      .maybeSingle();
    if (data?.role) return data.role as CallerRole;
  }

  if (call.caller_phone) {
    const { data } = await supabase
      .from("users_directory")
      .select("role")
      .eq("phone", call.caller_phone)
      .limit(1)
      .maybeSingle();
    if (data?.role) return data.role as CallerRole;
  }

  return "unknown";
}

const CALL_TIMEOUT_MS = 45_000;

export function useInternalIncomingCalls(myProfileId: string | null, myRole?: string) {
  const [incomingCalls, setIncomingCalls] = useState<InternalIncomingCall[]>([]);
  const incomingCallsRef = useRef<InternalIncomingCall[]>([]);
  const { startRinging, stopRinging } = useCallSound();
  const timeoutsRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  // Sync ref + trigger sound with most critical role
  useEffect(() => {
    incomingCallsRef.current = incomingCalls;
    if (incomingCalls.length > 0) {
      const criticalRole = getMostCriticalRole(incomingCalls);
      startRinging(undefined, criticalRole);
    } else {
      stopRinging();
    }
  }, [incomingCalls, startRinging, stopRinging]);

  useEffect(() => () => stopRinging(), [stopRinging]);

  // Cleanup all timeouts on unmount
  useEffect(() => {
    return () => {
      timeoutsRef.current.forEach(t => clearTimeout(t));
      timeoutsRef.current.clear();
    };
  }, []);

  /** Start a 45s timeout for a call */
  const startTimeout = useCallback((callId: string) => {
    // Don't duplicate
    if (timeoutsRef.current.has(callId)) return;

    const timer = setTimeout(async () => {
      timeoutsRef.current.delete(callId);
      // Check if call is still ringing locally
      if (!incomingCallsRef.current.some(c => c.id === callId)) return;

      // Mark as missed in DB — optimistic, only if still ringing
      await supabase.from("call_history").update({
        status: "missed" as const,
        ended_at: new Date().toISOString(),
        ended_by: "timeout",
      }).eq("id", callId).eq("status", "ringing");

      // The Realtime UPDATE listener will remove it from the array
    }, CALL_TIMEOUT_MS);

    timeoutsRef.current.set(callId, timer);
  }, []);

  /** Clear timeout for a call */
  const clearCallTimeout = useCallback((callId: string) => {
    const timer = timeoutsRef.current.get(callId);
    if (timer) {
      clearTimeout(timer);
      timeoutsRef.current.delete(callId);
    }
  }, []);

  /** Add a call to the array if not already present */
  const addCall = useCallback(async (rawCall: any) => {
    const exists = incomingCallsRef.current.some(c => c.id === rawCall.id);
    if (exists) return;

    const callerRole = await resolveCallerRole(rawCall);
    const enriched: InternalIncomingCall = {
      id: rawCall.id,
      channel_name: rawCall.channel_name,
      caller_name: rawCall.caller_name,
      caller_phone: rawCall.caller_phone,
      call_type: rawCall.call_type,
      has_video: rawCall.has_video ?? false,
      started_at: rawCall.started_at,
      caller_lat: rawCall.caller_lat,
      caller_lng: rawCall.caller_lng,
      operator_id: rawCall.operator_id,
      caller_role: callerRole,
    };
    setIncomingCalls(prev => {
      if (prev.some(c => c.id === enriched.id)) return prev;
      const updated = [...prev, enriched];
      return updated.slice(-10);
    });

    // Start 45s timeout
    startTimeout(rawCall.id);
  }, [startTimeout]);

  /** Remove a call from the array */
  const removeCall = useCallback((callId: string) => {
    clearCallTimeout(callId);
    setIncomingCalls(prev => prev.filter(c => c.id !== callId));
  }, [clearCallTimeout]);

  // Mobile caller roles that should trigger internal call detection
  // NOTE: "citoyen" is intentionally excluded — citizen calls go through the SOS queue system
  const MOBILE_CALLER_ROLES = ["secouriste", "volontaire", "hopital"];

  // Fetch any existing ringing internal calls on mount (only for operators)
  useEffect(() => {
    if (!myProfileId) return;
    // Role guard: only operators should see internal calls
    if (myRole && !["call_center", "admin", "superviseur", "operateur"].includes(myRole)) return;
    let cancelled = false;

    const fetchPending = async () => {
      // Fetch calls that are either call_type=internal OR from mobile roles (secouriste, hopital, volontaire)
      const { data } = await supabase
        .from("call_history")
        .select("*")
        .is("operator_id", null)
        .eq("status", "ringing")
        .or("call_type.eq.internal,role.in.(secouriste,volontaire,hopital)")
        .order("started_at", { ascending: true })
        .limit(10);

      if (!cancelled && data && data.length > 0) {
        for (const call of data) {
          await addCall(call);
        }
      }
    };

    fetchPending();
    return () => { cancelled = true; };
  }, [myProfileId, myRole, addCall]);

  // Realtime listener — two channels: one for call_type=internal, one for all inserts (client-side filtered)
  useEffect(() => {
    if (!myProfileId) return;
    // Role guard
    if (myRole && !["call_center", "admin", "superviseur", "operateur"].includes(myRole)) return;

    const uid = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

    // Channel 1: call_type=internal (server-side filtered)
    const channelInternal = supabase
      .channel(`internal-calls-typed-${uid}`)
      .on("postgres_changes", {
        event: "INSERT",
        schema: "public",
        table: "call_history",
        filter: "call_type=eq.internal",
      }, (payload) => {
        const call = payload.new as any;
        if (call.status === "ringing" && !call.operator_id) {
          addCall(call);
        }
      })
      .on("postgres_changes", {
        event: "UPDATE",
        schema: "public",
        table: "call_history",
        filter: "call_type=eq.internal",
      }, (payload) => {
        const call = payload.new as any;
        if (["completed", "missed", "failed", "active"].includes(call.status)) {
          removeCall(call.id);
        }
      })
      .subscribe();

    // Channel 2: catch mobile-role calls that may not use call_type=internal
    // Listen to ALL inserts and filter client-side by role field
    const channelMobile = supabase
      .channel(`internal-calls-mobile-${uid}`)
      .on("postgres_changes", {
        event: "INSERT",
        schema: "public",
        table: "call_history",
      }, (payload) => {
        const call = payload.new as any;
        if (
          call.status === "ringing" &&
          !call.operator_id &&
          call.call_type !== "internal" &&
          MOBILE_CALLER_ROLES.includes(call.role)
        ) {
          addCall(call);
        }
      })
      .on("postgres_changes", {
        event: "UPDATE",
        schema: "public",
        table: "call_history",
      }, (payload) => {
        const call = payload.new as any;
        if (
          MOBILE_CALLER_ROLES.includes(call.role) &&
          ["completed", "missed", "failed", "active"].includes(call.status)
        ) {
          removeCall(call.id);
        }
      })
      .subscribe();

    return () => {
      supabase.removeChannel(channelInternal);
      supabase.removeChannel(channelMobile);
    };
  }, [myProfileId, myRole, addCall, removeCall]);

  // Answer: claim the call by setting operator_id to self + status active
  // Verify the claiming actually succeeded (race condition protection)
  const answerCall = useCallback(async (callId: string) => {
    stopRinging();
    clearCallTimeout(callId);
    const { data, error } = await supabase.from("call_history").update({
      status: "active" as const,
      operator_id: myProfileId,
      answered_at: new Date().toISOString(),
    }).eq("id", callId).eq("status", "ringing").select("id").maybeSingle();

    if (error || !data) {
      // Another operator already claimed this call
      removeCall(callId);
      return false;
    }
    removeCall(callId);
    return true;
  }, [stopRinging, myProfileId, removeCall, clearCallTimeout]);

  // Reject: log to call_rejections then dismiss locally
  const rejectCall = useCallback(async (_callId: string) => {
    if (myProfileId) {
      // Fire-and-forget audit log
      supabase.from("call_rejections" as any).insert({
        call_id: _callId,
        operator_id: myProfileId,
        reason: "manual",
      }).then(({ error }) => {
        if (error) console.warn("[InternalCalls] Failed to log rejection:", error.message);
      });
    }
    removeCall(_callId);
  }, [removeCall, myProfileId]);

  return {
    /** Array of all ringing internal calls */
    incomingInternalCalls: incomingCalls,
    /** Legacy single-call compat: first call or null */
    incomingInternalCall: incomingCalls[0] ?? null,
    answerInternalCall: answerCall,
    rejectInternalCall: rejectCall,
  };
}
