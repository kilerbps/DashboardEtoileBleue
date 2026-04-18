/**
 * ============================================================================
 * useCallQueue — File d'attente intelligente pour les appels d'urgence
 * ============================================================================
 *
 * SCALABILITÉ :
 * - Realtime géré par GlobalIncomingCallsTerminal (source unique).
 * - Polling 10s comme filet de sécurité uniquement.
 *
 * DISTRIBUTION DYNAMIQUE :
 * - Les appels sont auto-assignés aux opérateurs via des triggers PostgreSQL
 * - Priorité : critical > high > medium > low
 *
 * CYCLE DE VIE :
 *   waiting → assigned (auto) → answered → completed | abandoned
 * ============================================================================
 */

import { useEffect, useCallback, useRef } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

/** Représentation d'un appel en file d'attente */
export interface QueueEntry {
  id: string;
  call_id: string | null;
  incident_id: string | null;
  channel_name: string;
  caller_name: string | null;
  caller_phone: string | null;
  priority: string;
  category: string;
  assigned_operator_id: string | null;
  status: string;
  estimated_wait_seconds: number;
  caller_lat: number | null;
  caller_lng: number | null;
  notes: string | null;
  created_at: string;
  assigned_at: string | null;
  answered_at: string | null;
  completed_at: string | null;
  abandoned_at: string | null;
}

/** Ordre de priorité pour le tri (plus petit = plus urgent) */
const PRIORITY_ORDER: Record<string, number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
};

/** Statistiques temps réel de la file */
export interface QueueStats {
  totalWaiting: number;
  criticalWaiting: number;
  highWaiting: number;
  mediumWaiting: number;
  lowWaiting: number;
  avgWaitSeconds: number;
  longestWaitSeconds: number;
  totalAssigned: number;
}

interface UseCallQueueOptions {
  /** Callback quand un appel est auto-assigné à cet opérateur */
  onCallAssigned?: (entry: QueueEntry) => void;
}

// ── Hook ──────────────────────────────────────────────────────────────────
// Realtime is handled exclusively by GlobalIncomingCallsTerminal.
// This hook provides query + mutations only, with a 10s polling fallback.

export function useCallQueue(operatorId?: string | null, options?: UseCallQueueOptions) {
  const queryClient = useQueryClient();
  const onCallAssignedRef = useRef(options?.onCallAssigned);
  onCallAssignedRef.current = options?.onCallAssigned;

  // ─── Requête : appels en attente + assignés (max 100) ──────────────────
  const { data: queue = [], ...queryRest } = useQuery({
    queryKey: ["call_queue"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("call_queue")
        .select("*")
        .in("status", ["waiting", "assigned", "answered"])
        .order("created_at", { ascending: true })
        .limit(100);
      if (error) throw error;
      
      // Dédupliquer par channel_name (garder le plus récent)
      const deduped = new Map<string, QueueEntry>();
      for (const entry of (data as QueueEntry[])) {
        const existing = deduped.get(entry.channel_name);
        if (!existing || new Date(entry.created_at) > new Date(existing.created_at)) {
          deduped.set(entry.channel_name, entry);
        }
      }
      
      return Array.from(deduped.values()).sort((a, b) => {
        const pa = PRIORITY_ORDER[a.priority] ?? 2;
        const pb = PRIORITY_ORDER[b.priority] ?? 2;
        if (pa !== pb) return pa - pb;
        return new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
      });
    },
    staleTime: 0,
    // Safety-net polling; Realtime is handled by GlobalIncomingCallsTerminal
    refetchInterval: 10_000,
  });

  // ─── Detect auto-assignment to this operator ───────────────────────────
  const prevAssignedRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!operatorId) return;
    const currentAssigned = new Set(
      queue
        .filter(q => q.assigned_operator_id === operatorId && q.status === "assigned")
        .map(q => q.id)
    );
    for (const id of currentAssigned) {
      if (!prevAssignedRef.current.has(id)) {
        const entry = queue.find(q => q.id === id);
        if (entry) onCallAssignedRef.current?.(entry);
      }
    }
    prevAssignedRef.current = currentAssigned;
  }, [queue, operatorId]);

  // ─── Statistiques calculées côté client ─────────────────────────────────
  const waitingCalls = queue.filter(q => q.status === "waiting");
  const stats: QueueStats = {
    totalWaiting: waitingCalls.length,
    criticalWaiting: waitingCalls.filter(q => q.priority === "critical").length,
    highWaiting: waitingCalls.filter(q => q.priority === "high").length,
    mediumWaiting: waitingCalls.filter(q => q.priority === "medium").length,
    lowWaiting: waitingCalls.filter(q => q.priority === "low").length,
    avgWaitSeconds: waitingCalls.length > 0
      ? Math.round(waitingCalls.reduce((acc, q) => acc + (Date.now() - new Date(q.created_at).getTime()) / 1000, 0) / waitingCalls.length)
      : 0,
    longestWaitSeconds: waitingCalls.length > 0
      ? Math.round(Math.max(...waitingCalls.map(q => (Date.now() - new Date(q.created_at).getTime()) / 1000)))
      : 0,
    totalAssigned: queue.filter(q => q.status === "assigned").length,
  };

  /** Appels assignés à cet opérateur spécifiquement */
  const myAssignedCalls = operatorId
    ? queue.filter(q => q.assigned_operator_id === operatorId && q.status === "assigned")
    : [];

  // ─── Mutations ──────────────────────────────────────────────────────────

  const enqueue = useMutation({
    mutationFn: async (entry: Partial<QueueEntry>) => {
      const { data, error } = await supabase
        .from("call_queue")
        .insert(entry as any)
        .select()
        .single();
      if (error) throw error;
      return data as QueueEntry;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["call_queue"] }),
  });

  const assignToOperator = useMutation({
    mutationFn: async ({ queueId, operatorId: opId }: { queueId: string; operatorId: string }) => {
      const { data, error } = await supabase
        .from("call_queue")
        .update({
          status: "assigned",
          assigned_operator_id: opId,
          assigned_at: new Date().toISOString(),
        })
        .eq("id", queueId)
        .select()
        .single();
      if (error) throw error;
      return data as QueueEntry;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["call_queue"] }),
  });

  const markAnswered = useMutation({
    mutationFn: async (queueId: string) => {
      const { error } = await supabase
        .from("call_queue")
        .update({ status: "answered", answered_at: new Date().toISOString() })
        .eq("id", queueId);
      if (error) throw error;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["call_queue"] }),
  });

  const markCompleted = useMutation({
    mutationFn: async (queueId: string) => {
      const { error } = await supabase
        .from("call_queue")
        .update({ status: "completed", completed_at: new Date().toISOString() })
        .eq("id", queueId);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["call_queue"] });
      queryClient.invalidateQueries({ queryKey: ["incidents"] });
    },
  });

  const markAbandoned = useMutation({
    mutationFn: async (queueId: string) => {
      const { error } = await supabase
        .from("call_queue")
        .update({ status: "abandoned", abandoned_at: new Date().toISOString() })
        .eq("id", queueId);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["call_queue"] });
      queryClient.invalidateQueries({ queryKey: ["incidents"] });
    },
  });

  const takeNext = useCallback(async (opId: string): Promise<QueueEntry | null> => {
    const nextCall = queue.find(q => q.status === "waiting");
    if (!nextCall) return null;
    return assignToOperator.mutateAsync({ queueId: nextCall.id, operatorId: opId });
  }, [queue, assignToOperator]);

  return {
    queue,
    stats,
    myAssignedCalls,
    enqueue,
    assignToOperator,
    markAnswered,
    markCompleted,
    markAbandoned,
    takeNext,
    ...queryRest,
  };
}
