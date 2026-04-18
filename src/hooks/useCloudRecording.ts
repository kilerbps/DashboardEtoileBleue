/**
 * useCloudRecording — Hook pour gérer l'enregistrement cloud Agora
 * Connecte les boutons REC du FullscreenCallPanel aux Edge Functions
 */

import { useState, useCallback, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

interface RecordingSession {
  lineId: string;
  channelName: string;
  resourceId: string;
  sid: string;
  callId?: string;
  incidentId?: string;
  startedAt: Date;
}

export function useCloudRecording() {
  const [activeSessions, setActiveSessions] = useState<Map<string, RecordingSession>>(new Map());
  const sessionsRef = useRef<Map<string, RecordingSession>>(new Map());

  const startRecording = useCallback(async (lineId: string, channelName: string, callId?: string, incidentId?: string) => {
    if (sessionsRef.current.has(lineId)) {
      toast.warning("Enregistrement déjà en cours sur cette ligne");
      return;
    }

    try {
      const { data, error } = await supabase.functions.invoke("startCloudRecording", {
        body: { channelName },
      });

      if (error || !data?.resourceId || !data?.sid) {
        console.error("[CloudRecording] Start error:", error || data);
        toast.error("Échec du démarrage de l'enregistrement");
        return;
      }

      const session: RecordingSession = {
        lineId,
        channelName,
        resourceId: data.resourceId,
        sid: data.sid,
        callId,
        incidentId,
        startedAt: new Date(),
      };

      sessionsRef.current.set(lineId, session);
      setActiveSessions(new Map(sessionsRef.current));
      toast.success("🔴 Enregistrement démarré");
    } catch (err) {
      console.error("[CloudRecording] Start exception:", err);
      toast.error("Erreur lors du démarrage de l'enregistrement");
    }
  }, []);

  const stopRecording = useCallback(async (lineId: string) => {
    const session = sessionsRef.current.get(lineId);
    if (!session) return;

    try {
      const { data, error } = await supabase.functions.invoke("stopCloudRecording", {
        body: {
          channelName: session.channelName,
          resourceId: session.resourceId,
          sid: session.sid,
        },
      });

      if (error) {
        console.error("[CloudRecording] Stop error:", error);
        toast.error("Échec de l'arrêt de l'enregistrement");
        return;
      }

      const durationSeconds = Math.floor((Date.now() - session.startedAt.getTime()) / 1000);
      const fileUrl = data?.fileUrl || data?.url || "";

      // Persist to call_recordings
      const { data: { user } } = await supabase.auth.getUser();

      await supabase.from("call_recordings").insert({
        call_id: session.callId || session.channelName,
        file_url: fileUrl || `recordings/${session.channelName}/${session.sid}`,
        file_type: "audio",
        duration_seconds: durationSeconds,
        agora_resource_id: session.resourceId,
        agora_sid: session.sid,
        channel_name: session.channelName,
        incident_id: session.incidentId || null,
        recorded_by: user?.id || null,
      } as any);

      sessionsRef.current.delete(lineId);
      setActiveSessions(new Map(sessionsRef.current));
      toast.success("Enregistrement sauvegardé");
    } catch (err) {
      console.error("[CloudRecording] Stop exception:", err);
      toast.error("Erreur lors de l'arrêt de l'enregistrement");
    }
  }, []);

  const toggleRecording = useCallback(async (lineId: string, channelName: string, callId?: string, incidentId?: string) => {
    if (sessionsRef.current.has(lineId)) {
      await stopRecording(lineId);
    } else {
      await startRecording(lineId, channelName, callId, incidentId);
    }
  }, [startRecording, stopRecording]);

  const isRecording = useCallback((lineId: string) => {
    return sessionsRef.current.has(lineId);
  }, []);

  const stopAll = useCallback(async () => {
    const promises = Array.from(sessionsRef.current.keys()).map(lineId => stopRecording(lineId));
    await Promise.allSettled(promises);
  }, [stopRecording]);

  return { activeSessions, startRecording, stopRecording, toggleRecording, isRecording, stopAll };
}
