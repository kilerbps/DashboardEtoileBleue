/**
 * GlobalIncomingCallsTerminal — Source UNIQUE pour la détection d'appels entrants.
 *
 * Monté dans ProtectedRoute. Rend IncomingCallsNotificationStack sur TOUTES les pages.
 *
 * Responsabilités :
 * - Écoute Realtime `call_history` pour détecter les fins d'appel (channels terminés)
 * - Écoute Realtime `call_queue` pour détecter les prises en charge par d'autres opérateurs
 * - Déclenche la sonnerie SOS via useCallSound
 * - Fournit le handler reject SOS (marque queue + incident)
 * - Dispatche des CustomEvents pour que Index.tsx démarre Agora
 * - Claim atomique avant décrochage (anti-doublon)
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { useCallQueue } from "@/hooks/useCallQueue";
import { useInternalIncomingCalls } from "@/hooks/useInternalIncomingCalls";
import { useOperatorCalls } from "@/hooks/useOperatorCalls";
import { useIncidents } from "@/hooks/useSupabaseData";
import { IncomingCallsNotificationStack } from "@/components/dashboard/IncomingCallsNotificationStack";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import type { QueueEntry } from "@/hooks/useCallQueue";
import { buildDisplayQueue, isSyntheticQueueEntry } from "@/lib/callQueueDisplay";
import { useCallSound } from "@/hooks/useCallSound";
import { useQueryClient, useQuery } from "@tanstack/react-query";
import { useSip, type SipIncomingCall } from "@/contexts/SipContext";
import { markChannelTerminated } from "@/stores/useTerminatedChannelsStore";

/** Info about a call taken by another operator */
export interface TakenCallInfo {
  channelName: string;
  operatorName: string;
  takenAt: number; // timestamp for auto-dismiss
}

export function GlobalIncomingCallsTerminal() {
  const { operator } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const answeringRef = useRef<Set<string>>(new Set());
  // Terminated channels — Map<channelName, timestamp> for individual TTL
  const [terminatedChannelsMap, setTerminatedChannelsMap] = useState<Map<string, number>>(new Map());
  // Realtime connection status
  const [realtimeConnected, setRealtimeConnected] = useState(false);

  // Calls taken by other operators — auto-dismissed after 3s
  const [takenCalls, setTakenCalls] = useState<TakenCallInfo[]>([]);

  const operatorId = operator?.id ?? null;
  const { data: incidents = [] } = useIncidents();

  // Users directory for resolving operator names
  const { data: usersDirectory = [] } = useQuery({
    queryKey: ["users_directory"],
    queryFn: async () => {
      const { data } = await supabase
        .from("users_directory")
        .select("id, first_name, last_name, auth_user_id")
        .in("role", ["call_center", "admin", "superviseur"]);
      return data ?? [];
    },
    staleTime: 30_000,
  });

  // Call queue (SOS) — single toast, no duplicate with Index.tsx
  const callQueue = useCallQueue(operatorId, {
    onCallAssigned: (entry) => {
      toast.info(`📞 Appel auto-assigné : ${entry.caller_name || "Inconnu"} (${entry.priority})`, { duration: 10000 });
    },
  });

  // Internal calls (secouristes → dashboard)
  const {
    incomingInternalCalls,
    answerInternalCall,
    rejectInternalCall,
  } = useInternalIncomingCalls(operatorId, operator?.role);

  // Operator-to-operator calls
  const operatorCalls = useOperatorCalls(operatorId);

  // SIP/PBX incoming calls
  const { incomingCall: sipIncomingCall, answerCall: sipAnswerCall, rejectCall: sipRejectCall } = useSip();

  // ─── Consolidated Realtime: call_history + call_queue in ONE channel ────
  const usersDirectoryRef = useRef(usersDirectory);
  usersDirectoryRef.current = usersDirectory;
  const operatorIdRef = useRef(operatorId);
  operatorIdRef.current = operatorId;

  useEffect(() => {
    let retryDelay = 1000;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let currentChannel: ReturnType<typeof supabase.channel> | null = null;

    function createChannel() {
      currentChannel = supabase
        .channel("global-terminal-consolidated-rt")
        .on("postgres_changes", {
          event: "UPDATE",
          schema: "public",
          table: "call_history",
        }, (payload) => {
          const newStatus = (payload.new as any)?.status;
          const channelName = (payload.new as any)?.channel_name;
          if (
            channelName &&
            (newStatus === "completed" || newStatus === "missed" || newStatus === "failed")
          ) {
            markChannelTerminated(channelName);
            setTerminatedChannelsMap((prev) => {
              if (prev.has(channelName)) return prev;
              const next = new Map(prev);
              next.set(channelName, Date.now());
              return next;
            });
            queryClient.invalidateQueries({ queryKey: ["call_queue"] });
            queryClient.invalidateQueries({ queryKey: ["incidents"] });
          }
        })
        // ── INSERT on call_queue: detect new queued calls immediately ──
        .on("postgres_changes", {
          event: "INSERT",
          schema: "public",
          table: "call_queue",
        }, () => {
          queryClient.refetchQueries({ queryKey: ["call_queue"] });
        })
        .on("postgres_changes", {
          event: "UPDATE",
          schema: "public",
          table: "call_queue",
        }, (payload) => {
          const newEntry = payload.new as any;
          const oldEntry = payload.old as any;
          const currentOpId = operatorIdRef.current;

          // Always invalidate on queue updates for freshness
          queryClient.invalidateQueries({ queryKey: ["call_queue"] });

          // Detect transition to "answered" by another operator
          if (
            newEntry?.status === "answered" &&
            oldEntry?.status !== "answered" &&
            newEntry.assigned_operator_id &&
            currentOpId &&
            newEntry.assigned_operator_id !== currentOpId
          ) {
            // Immediately add to terminatedChannels so it's filtered out of displayQueue
            // before the next refetch — prevents re-ringing on other operators
            markChannelTerminated(newEntry.channel_name);
            setTerminatedChannelsMap((prev) => {
              if (prev.has(newEntry.channel_name)) return prev;
              const next = new Map(prev);
              next.set(newEntry.channel_name, Date.now());
              return next;
            });
            // Notify Index.tsx immediately so its displayQueue is updated
            window.dispatchEvent(new CustomEvent("terminated-channel", { detail: { channelName: newEntry.channel_name } }));

            const opUser = usersDirectoryRef.current.find(
              (u) => u.id === newEntry.assigned_operator_id || u.auth_user_id === newEntry.assigned_operator_id
            );
            const opName = opUser ? `${opUser.first_name} ${opUser.last_name}`.trim() : "Un opérateur";

            setTakenCalls((prev) => {
              if (prev.some((t) => t.channelName === newEntry.channel_name)) return prev;
              return [...prev, {
                channelName: newEntry.channel_name,
                operatorName: opName,
                takenAt: Date.now(),
              }];
            });
          }
        })
        // ── INSERT on incidents: immediately detect new incidents for fallback queue ──
        .on("postgres_changes", {
          event: "INSERT",
          schema: "public",
          table: "incidents",
        }, () => {
          queryClient.refetchQueries({ queryKey: ["incidents"] });
          // Delay call_queue refetch to let the DB trigger create the queue entry
          setTimeout(() => {
            queryClient.refetchQueries({ queryKey: ["call_queue"] });
          }, 300);
          // Safety net: refetch again after 1s in case trigger was slow
          setTimeout(() => {
            queryClient.refetchQueries({ queryKey: ["call_queue"] });
          }, 1000);
        })
        .subscribe((status) => {
          if (status === "SUBSCRIBED") {
            retryDelay = 1000; // Reset backoff on success
            setRealtimeConnected(true);
            // On first successful subscription, force a fresh fetch to catch any
            // calls that arrived while the channel was connecting
            queryClient.invalidateQueries({ queryKey: ["call_queue"] });
            queryClient.invalidateQueries({ queryKey: ["incidents"] });
          } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
            setRealtimeConnected(false);
            // Retry with exponential backoff
            if (currentChannel) {
              supabase.removeChannel(currentChannel);
              currentChannel = null;
            }
            retryTimer = setTimeout(() => {
              createChannel();
            }, retryDelay);
            retryDelay = Math.min(retryDelay * 2, 30_000);
          }
        });
    }

    createChannel();

    return () => {
      if (retryTimer) clearTimeout(retryTimer);
      if (currentChannel) supabase.removeChannel(currentChannel);
      setRealtimeConnected(false);
    };
  }, [queryClient]);

  // Auto-dismiss taken calls after 3s
  useEffect(() => {
    if (takenCalls.length === 0) return;
    const timer = setInterval(() => {
      const now = Date.now();
      setTakenCalls((prev) => prev.filter((t) => now - t.takenAt < 3000));
    }, 500);
    return () => clearInterval(timer);
  }, [takenCalls.length]);

  // Clean up old terminated channels individually (TTL: 2 minutes per entry)
  useEffect(() => {
    if (terminatedChannelsMap.size === 0) return;
    const timer = setInterval(() => {
      const now = Date.now();
      setTerminatedChannelsMap((prev) => {
        let changed = false;
        const next = new Map<string, number>();
        for (const [ch, ts] of prev) {
          if (now - ts < 120_000) {
            next.set(ch, ts);
          } else {
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    }, 15_000);
    return () => clearInterval(timer);
  }, [terminatedChannelsMap.size]);

  // Derive Set from Map for downstream usage
  const terminatedChannels = useMemo(
    () => new Set(terminatedChannelsMap.keys()),
    [terminatedChannelsMap],
  );

  const displayQueue = useMemo(
    () => buildDisplayQueue(callQueue.queue, incidents, operatorId, operator?.userId ?? null, terminatedChannels),
    [callQueue.queue, incidents, operatorId, operator?.userId, terminatedChannels],
  );

  // Enrich queue entries with has_video info from call_history
  const { data: recentCallHistory = [] } = useQuery({
    queryKey: ["call_history_video_check"],
    queryFn: async () => {
      const { data } = await supabase
        .from("call_history")
        .select("channel_name, has_video")
        .eq("status", "ringing")
        .order("created_at", { ascending: false })
        .limit(50);
      return data ?? [];
    },
    staleTime: 3000,
    refetchInterval: 5000,
  });

  const videoChannels = useMemo(() => {
    const set = new Set<string>();
    for (const ch of recentCallHistory) {
      if (ch.has_video) set.add(ch.channel_name);
    }
    return set;
  }, [recentCallHistory]);

  const isOnDashboard = location.pathname === "/";

  // === SOS Ringing Logic ===
  const { startRinging, stopRinging } = useCallSound();

  // Ring for: "waiting" (all operators) or "assigned" to THIS operator — never "answered"
  // Calls assigned to OTHER operators should be visible but NOT ring here
  const ringableQueue = useMemo(
    () => displayQueue.filter((e) => {
      if (e.status === "answered") return false;
      if (e.status === "assigned") {
        // Only ring if assigned to the current operator
        return e.assigned_operator_id === operatorId || e.assigned_operator_id === operator?.userId;
      }
      return true; // "waiting" rings for everyone
    }),
    [displayQueue, operatorId, operator?.userId],
  );

  useEffect(() => {
    const hasRingableQueue = ringableQueue.length > 0;
    const hasSipCall = !!sipIncomingCall;

    if (hasRingableQueue) {
      const topPriority = ringableQueue.reduce((best, e) => {
        const order: Record<string, number> = { critical: 0, high: 1, medium: 2, low: 3 };
        return (order[e.priority] ?? 2) < (order[best] ?? 2) ? e.priority : best;
      }, ringableQueue[0].priority);
      void startRinging(topPriority as any, "citoyen");
      return;
    }

    if (hasSipCall) {
      void startRinging("high" as any, "call_center");
      return;
    }

    // Note: internal calls manage their own ringing via useInternalIncomingCalls
    // Only stop if no internal calls are ringing either
    if (incomingInternalCalls.length === 0) {
      stopRinging();
    }
  }, [ringableQueue, sipIncomingCall, incomingInternalCalls.length, startRinging, stopRinging]);

  /** Dispatch a custom event so Index.tsx can start Agora */
  const dispatchPendingEvent = useCallback((type: string, detail: any) => {
    sessionStorage.setItem(`pending-answer-${type}`, JSON.stringify(detail));
    window.dispatchEvent(new CustomEvent("pending-call-answered", { detail: { type, ...detail } }));
  }, []);

  const buildPendingSOSPayload = useCallback((entry: QueueEntry) => ({
    queueId: entry.id,
    channelName: entry.channel_name,
    incidentId: entry.incident_id,
    callerName: entry.caller_name,
    callerPhone: entry.caller_phone,
    callerLat: entry.caller_lat,
    callerLng: entry.caller_lng,
    priority: entry.priority,
    category: entry.category,
    createdAt: entry.created_at,
    hasVideo: videoChannels.has(entry.channel_name),
  }), [videoChannels]);

  // === Atomic claim helper ===
  const attemptAtomicClaim = useCallback(async (entry: QueueEntry): Promise<boolean> => {
    // Use the atomic backend RPC — it claims call_queue + incident in one transaction
    const { data: claimRaw, error } = await supabase.rpc("claim_incoming_call", {
      p_channel_name: entry.channel_name,
    });
    const claimResult = claimRaw as { success?: boolean; error?: string; already_claimed?: boolean } | null;

    if (error || !claimResult?.success) {
      return false;
    }
    return true;
  }, []);

  // Answer SOS — atomic claim, redirect if needed
  const handleAnswerSOS = useCallback(async (entry: QueueEntry) => {
    if (answeringRef.current.has(entry.id)) return;
    answeringRef.current.add(entry.id);
    try {
      // Claim handled by RPC now

      // Atomic claim
      const claimed = await attemptAtomicClaim(entry);
      if (!claimed) {
        toast.warning("⚠️ Cet appel a déjà été pris par un autre opérateur");
        answeringRef.current.delete(entry.id);
        queryClient.invalidateQueries({ queryKey: ["call_queue"] });
        return;
      }

      // Add to terminated so it's filtered out immediately
      markChannelTerminated(entry.channel_name);
      setTerminatedChannelsMap((prev) => {
        const next = new Map(prev);
        next.set(entry.channel_name, Date.now());
        return next;
      });
      // Notify Index.tsx via CustomEvent so its displayQueue is updated optimistically
      window.dispatchEvent(new CustomEvent("terminated-channel", { detail: { channelName: entry.channel_name } }));

      stopRinging();

      const payload = buildPendingSOSPayload(entry);
      if (isOnDashboard) {
        dispatchPendingEvent("sos", payload);
      } else {
        sessionStorage.setItem("pending-answer-sos", JSON.stringify(payload));
        navigate("/");
      }
    } finally {
      answeringRef.current.delete(entry.id);
    }
  }, [operatorId, attemptAtomicClaim, isOnDashboard, navigate, dispatchPendingEvent, buildPendingSOSPayload, stopRinging, queryClient]);

  // Reject SOS — mark queue abandoned + incident ended
  const handleRejectSOS = useCallback(async (entry: QueueEntry) => {
    const isFallback = isSyntheticQueueEntry(entry);

    markChannelTerminated(entry.channel_name);
    setTerminatedChannelsMap((prev) => {
      const next = new Map(prev);
      next.set(entry.channel_name, Date.now());
      return next;
    });

    if (!isFallback) {
      await supabase.from("call_queue").update({
        status: "abandoned",
        abandoned_at: new Date().toISOString(),
      }).eq("id", entry.id).in("status", ["waiting", "assigned"]);
    }

    if (entry.incident_id) {
      await supabase.from("incidents").update({
        status: "ended" as any,
        ended_by: "operator_rejected",
        updated_at: new Date().toISOString(),
      }).eq("id", entry.incident_id);
    }

    queryClient.invalidateQueries({ queryKey: ["call_queue"] });
    queryClient.invalidateQueries({ queryKey: ["incidents"] });

    toast.info(`Appel de ${entry.caller_name || "Inconnu"} refusé`);
  }, [queryClient]);

  // Answer internal call — claim in DB, redirect if needed
  const handleAnswerInternal = useCallback(async (callId: string, channelName: string, hasVideo: boolean) => {
    if (answeringRef.current.has(callId)) return;
    answeringRef.current.add(callId);
    try {
      const claimed = await answerInternalCall(callId);
      if (!claimed) {
        toast.info("Un autre opérateur a déjà décroché cet appel");
        return;
      }

      if (operator) {
        await supabase.from("users_directory").update({
          is_on_call: true,
          active_call_id: channelName,
        } as any).eq("id", operator.id);
      }

      stopRinging();

      if (isOnDashboard) {
        dispatchPendingEvent("internal", { callId, channelName, hasVideo });
      } else {
        sessionStorage.setItem("pending-answer-internal", JSON.stringify({ callId, channelName, hasVideo }));
        navigate("/");
      }
    } finally {
      answeringRef.current.delete(callId);
    }
  }, [answerInternalCall, operator, isOnDashboard, navigate, dispatchPendingEvent, stopRinging]);

  // Reject internal
  const handleRejectInternal = useCallback(async (callId: string) => {
    rejectInternalCall(callId);
  }, [rejectInternalCall]);

  // Answer operator call — claim in DB, redirect if needed
  const handleAnswerOperator = useCallback(async (callId: string, channelName: string, type: "audio" | "video") => {
    if (answeringRef.current.has(callId)) return;
    answeringRef.current.add(callId);
    try {
      await operatorCalls.answerCall(callId);

      stopRinging();

      if (isOnDashboard) {
        dispatchPendingEvent("operator", { callId, channelName, type });
      } else {
        sessionStorage.setItem("pending-answer-operator", JSON.stringify({ callId, channelName, type }));
        navigate("/");
      }
    } finally {
      answeringRef.current.delete(callId);
    }
  }, [operatorCalls, isOnDashboard, navigate, dispatchPendingEvent, stopRinging]);

  // Reject operator call
  const handleRejectOperator = useCallback(async (callId: string) => {
    await operatorCalls.rejectCall(callId);
  }, [operatorCalls]);

  // SIP handlers
  const handleAnswerSip = useCallback(() => {
    stopRinging();
    sipAnswerCall();
  }, [stopRinging, sipAnswerCall]);

  const handleRejectSip = useCallback(() => {
    stopRinging();
    sipRejectCall();
  }, [stopRinging, sipRejectCall]);

  return (
    <IncomingCallsNotificationStack
      queueCalls={displayQueue}
      internalCalls={incomingInternalCalls}
      operatorCall={operatorCalls.incomingCall}
      sipCall={sipIncomingCall ?? null}
      onAnswerSOS={handleAnswerSOS}
      onRejectSOS={handleRejectSOS}
      onAnswerInternal={handleAnswerInternal}
      onRejectInternal={handleRejectInternal}
      onAnswerOperator={handleAnswerOperator}
      onRejectOperator={handleRejectOperator}
      onAnswerSip={handleAnswerSip}
      onRejectSip={handleRejectSip}
      operatorId={operatorId}
      takenCalls={takenCalls}
      videoChannels={videoChannels}
      realtimeConnected={realtimeConnected}
    />
  );
}
