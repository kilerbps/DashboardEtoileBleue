/**
 * =============================================================================
 * useMultiCall — Gestion multi-lignes d'appels audio/vidéo via Agora RTC SDK
 * =============================================================================
 *
 * Ce hook orchestre jusqu'à 3 appels simultanés, chacun avec son propre client
 * Agora RTC isolé. Un seul appel peut être « active » à la fois (audio non muté),
 * les autres sont automatiquement mis en attente (hold).
 *
 * ARCHITECTURE :
 * - Chaque ligne possède un `IAgoraRTCClient` indépendant
 * - Les pistes audio/vidéo sont créées et publiées par ligne
 * - Le hold/resume contrôle `audioTrack.setEnabled()` pour isoler l'audio
 *
 * CATÉGORIES D'APPELS :
 * - "sos"      → Appels d'urgence entrants (citoyens)
 * - "internal" → Appels inter-opérateurs (centre de commandement)
 * - "field"    → Appels vers les unités de terrain (secouristes)
 * - "outbound" → Appels sortants vers citoyens
 *
 * EDGE CASES GÉRÉS :
 * - Déconnexion réseau → reconnexion automatique via Agora
 * - user-left distant  → raccrochage automatique si plus de participants
 * - Capacité maximale  → rejet silencieux au-delà de MAX_LINES
 * - Nettoyage complet  → fermeture de toutes les pistes et intervals
 *
 * @module useMultiCall
 * =============================================================================
 */

import { useState, useCallback, useRef, useEffect } from "react";
import AgoraRTC, {
  type IAgoraRTCClient,
  type IMicrophoneAudioTrack,
  type ICameraVideoTrack,
  type IAgoraRTCRemoteUser,
} from "agora-rtc-sdk-ng";
import { supabase } from "@/integrations/supabase/client";
import { type SOSCall } from "@/types/models";

/** Identifiant de l'application Agora — clé publique (publishable) */
const AGORA_APP_ID = "e2e0e5a6ef0d4ce3b2ab9efad48d62cf";

/** Nombre maximum de lignes simultanées autorisées */
const MAX_LINES = 3;

/** Supprime les logs verbeux d'Agora en production (3 = erreurs uniquement) */
AgoraRTC.setLogLevel(3);

/**
 * Récupère un token RTC temporaire depuis l'Edge Function backend.
 * Le token est signé avec le certificat Agora stocké côté serveur.
 *
 * @param channelName - Nom du canal Agora à rejoindre
 * @param uid         - Identifiant utilisateur Agora (0 = auto-assigné)
 * @returns           Token RTC valide pour 1 heure
 * @throws            Si l'Edge Function échoue ou est inaccessible
 */
async function fetchToken(channelName: string, uid: number = 0): Promise<string> {
  const { data, error } = await supabase.functions.invoke("agora-token", {
    body: { channelName, uid, role: "publisher", expireTime: 3600 },
  });
  if (error) throw new Error("Token Agora indisponible");
  return data.token;
}

// ---------------------------------------------------------------------------
// Types publics
// ---------------------------------------------------------------------------

/** États possibles d'une ligne d'appel */
export type CallLineStatus = "ringing" | "connecting" | "active" | "on_hold" | "ended";

/** Catégorie fonctionnelle d'un appel */
export type CallCategory = "sos" | "internal" | "field" | "outbound";

/**
 * Représentation d'une ligne d'appel visible par les composants UI.
 * Contient toutes les métadonnées nécessaires à l'affichage et au contrôle.
 */
export interface CallLine {
  /** Identifiant unique de la ligne (ex: "line-INC-001-1711628400000") */
  id: string;
  /** Données de l'appel source (nom, téléphone, coordonnées, etc.) */
  call: SOSCall;
  /** État courant de la ligne */
  status: CallLineStatus;
  /** Nom du canal Agora associé */
  channelName: string;
  /** Durée écoulée en secondes depuis la connexion */
  elapsed: number;
  /** Indicateur d'enregistrement actif */
  isRecording: boolean;
  /** Micro coupé par l'opérateur */
  isMuted: boolean;
  /** Caméra active sur cette ligne */
  isVideoOn: boolean;
  /** Catégorie fonctionnelle de l'appel */
  category: CallCategory;
  /** Liste des utilisateurs distants connectés au canal */
  remoteUsers: IAgoraRTCRemoteUser[];
  /** Niveau audio du micro local (0-100) */
  audioLevel: number;
}

// ---------------------------------------------------------------------------
// Types internes (non exportés)
// ---------------------------------------------------------------------------

/**
 * Référence interne associée à chaque ligne d'appel.
 * Stocke le client Agora, les pistes média et les timers.
 */
interface LineRef {
  client: IAgoraRTCClient;
  audioTrack: IMicrophoneAudioTrack | null;
  videoTrack: ICameraVideoTrack | null;
  /** Timer pour incrémenter la durée chaque seconde */
  timer: ReturnType<typeof setInterval> | null;
  /** Timer pour échantillonner le niveau audio toutes les 200ms */
  audioLevelTimer: ReturnType<typeof setInterval> | null;
  /** Agora Cloud Recording resource ID */
  recordingResourceId: string | null;
  /** Agora Cloud Recording session ID */
  recordingSid: string | null;
  /** Realtime subscription cleanup */
  realtimeCleanup: (() => void) | null;
  /** answered_at timestamp from DB (ISO string) for synced timer */
  answeredAt: string | null;
}

/** Options de démarrage d'une nouvelle ligne */
export interface StartLineOptions {
  category?: CallCategory;
  withVideo?: boolean;
}

// ---------------------------------------------------------------------------
// Hook principal
// ---------------------------------------------------------------------------

/**
 * Hook de gestion multi-lignes d'appels.
 *
 * @returns Objet contenant l'état des lignes et les fonctions de contrôle
 *
 * @example
 * ```tsx
 * const { lines, activeLine, startLine, endLine, toggleMute } = useMultiCall();
 *
 * // Démarrer un appel SOS
 * await startLine(sosCall, { category: "sos" });
 *
 * // Couper le micro
 * await toggleMute(activeLine.id);
 * ```
 */
export function useMultiCall() {
  const [lines, setLines] = useState<CallLine[]>([]);

  /** Map des références internes (client Agora, pistes) par lineId */
  const lineRefs = useRef<Map<string, LineRef>>(new Map());

  /** Ref synchrone pour accéder aux lignes dans les callbacks asynchrones */
  const linesRef = useRef<CallLine[]>([]);
  linesRef.current = lines;

  // -------------------------------------------------------------------------
  // Hold / Resume
  // -------------------------------------------------------------------------

  /**
   * Met une ligne en attente — désactive la piste audio locale.
   * L'interlocuteur n'entend plus rien mais reste connecté au canal.
   */
  const holdLine = useCallback(async (lineId: string) => {
    const ref = lineRefs.current.get(lineId);
    if (ref?.audioTrack) await ref.audioTrack.setEnabled(false);
    setLines(prev => prev.map(l =>
      l.id === lineId ? { ...l, status: "on_hold" as const } : l
    ));
  }, []);

  /**
   * Reprend une ligne en attente — réactive l'audio et met les autres en hold.
   * Respecte l'état mute : si le micro était coupé avant le hold, il le reste.
   */
  const resumeLine = useCallback(async (lineId: string) => {
    // Mettre toutes les autres lignes actives en hold
    for (const [id, ref] of lineRefs.current.entries()) {
      if (id !== lineId && ref.audioTrack) {
        await ref.audioTrack.setEnabled(false);
      }
    }

    const currentLine = linesRef.current.find(l => l.id === lineId);
    const wasMuted = currentLine?.isMuted ?? false;

    setLines(prev => prev.map(l => {
      if (l.id === lineId) return { ...l, status: "active" as const };
      if (l.status === "active") return { ...l, status: "on_hold" as const };
      return l;
    }));

    // Réactiver l'audio seulement si le micro n'était pas muté
    const ref = lineRefs.current.get(lineId);
    if (ref?.audioTrack && !wasMuted) {
      await ref.audioTrack.setEnabled(true);
    }
  }, []);

  // -------------------------------------------------------------------------
  // Démarrage d'une ligne
  // -------------------------------------------------------------------------

  /**
   * Démarre une nouvelle ligne d'appel.
   *
   * Processus :
   * 1. Vérifie la capacité (max 3 lignes)
   * 2. Met l'appel actif courant en hold si nécessaire
   * 3. Crée un nouveau client Agora isolé
   * 4. Récupère un token RTC depuis le backend
   * 5. Rejoint le canal et publie les pistes audio (+ vidéo optionnelle)
   * 6. Démarre les timers (durée + monitoring audio)
   *
   * @param call    - Données de l'appel (SOSCall)
   * @param options - Catégorie et activation vidéo
   * @returns       Identifiant de la ligne créée, ou null en cas d'échec
   */
  /** Guard against double-clicks on startLine */
  const connectingRef = useRef<Set<string>>(new Set());

  const startLine = useCallback(async (
    call: SOSCall,
    options?: StartLineOptions
  ): Promise<string | null> => {
    // Debounce: prevent duplicate startLine for same call
    if (connectingRef.current.has(call.id)) return null;
    connectingRef.current.add(call.id);

    const currentLines = linesRef.current;
    const activeLinesCount = currentLines.filter(l => l.status !== "ended").length;

    if (activeLinesCount >= MAX_LINES) {
      console.warn("[MultiCall] Capacité maximale atteinte (%d/%d)", activeLinesCount, MAX_LINES);
      connectingRef.current.delete(call.id);
      return null;
    }

    const lineId = `line-${call.id}-${Date.now()}`;
    const channelName = call.id;
    const category = options?.category || "sos";
    const withVideo = options?.withVideo || false;

    // Mettre l'appel actif courant en hold
    const currentActive = currentLines.find(l => l.status === "active");
    if (currentActive) {
      await holdLine(currentActive.id);
    }

    // Créer la ligne en état "connecting"
    const newLine: CallLine = {
      id: lineId,
      call,
      status: "connecting",
      channelName,
      elapsed: 0,
      isRecording: false,
      isMuted: false,
      isVideoOn: false,
      category,
      remoteUsers: [],
      audioLevel: 0,
    };

    setLines(prev => [...prev, newLine]);

    try {
      // Créer un client Agora dédié à cette ligne
      const client = AgoraRTC.createClient({ mode: "rtc", codec: "vp8" });

      // --- Événements Agora ---

      /** Un utilisateur distant publie un flux — s'abonner automatiquement */
      client.on("user-published", async (user, mediaType) => {
        await client.subscribe(user, mediaType);
        if (mediaType === "audio") user.audioTrack?.play();
        setLines(prev => prev.map(l =>
          l.id === lineId ? { ...l, remoteUsers: [...client.remoteUsers] } : l
        ));
      });

      /** Un utilisateur distant retire un flux */
      client.on("user-unpublished", () => {
        setLines(prev => prev.map(l =>
          l.id === lineId ? { ...l, remoteUsers: [...client.remoteUsers] } : l
        ));
      });

      /**
       * Un utilisateur distant quitte le canal.
       * Si plus aucun participant distant, on considère l'appel terminé
       * et on déclenche un raccrochage automatique après 3 secondes.
       */
      client.on("user-left", (user, reason) => {
        // Utilisateur distant parti — vérifier s'il reste des participants

        setLines(prev => {
          const updatedLine = prev.find(l => l.id === lineId);
          if (!updatedLine) return prev;

          const remainingRemote = client.remoteUsers;

          // Si plus personne dans le canal, programmer un auto-hangup
          if (remainingRemote.length === 0) {
            // Plus de participants distants — auto-hangup dans 3s
            setTimeout(() => {
              // Vérifier qu'il n'y a toujours personne avant de raccrocher
              const ref = lineRefs.current.get(lineId);
              if (ref && ref.client.remoteUsers.length === 0) {
                endLineInternal(lineId);
              }
            }, 3000);
          }

          return prev.map(l =>
            l.id === lineId ? { ...l, remoteUsers: [...remainingRemote] } : l
          );
        });
      });

      /** Reconnexion automatique sur perte de connexion avec backoff exponentiel */
      let reconnectAttempt = 0;
      const MAX_RECONNECT = 5;
      let reconnecting = false;

      client.on("connection-state-change", (curState, prevState) => {
        if (curState === "DISCONNECTED" && prevState === "CONNECTED" && !reconnecting) {
          reconnecting = true;
          reconnectAttempt = 0;

          const tryReconnect = async () => {
            if (reconnectAttempt >= MAX_RECONNECT) {
              console.error("[MultiCall] Reconnexion échouée après %d tentatives", MAX_RECONNECT);
              reconnecting = false;
              endLineInternal(lineId);
              return;
            }
            reconnectAttempt++;
            const delay = Math.min(1000 * Math.pow(2, reconnectAttempt - 1), 10000);
            await new Promise(r => setTimeout(r, delay));
            try {
              const newToken = await fetchToken(channelName);
              await client.join(AGORA_APP_ID, channelName, newToken, null);
              if (audioTrack) await client.publish([audioTrack]);
              console.log("[MultiCall] Reconnecté (tentative %d)", reconnectAttempt);
              reconnecting = false;
              reconnectAttempt = 0;
            } catch {
              tryReconnect();
            }
          };
          tryReconnect();
        } else if (curState === "CONNECTED") {
          reconnecting = false;
          reconnectAttempt = 0;
        }
      });

      // --- Rejoindre le canal ---
      const token = await fetchToken(channelName);
      await client.join(AGORA_APP_ID, channelName, token, null);

      // --- Créer et publier la piste audio ---
      const audioTrack = await AgoraRTC.createMicrophoneAudioTrack({
        AEC: true,  // Annulation d'écho
        AGC: true,  // Contrôle automatique du gain
        ANS: true,  // Suppression du bruit
        encoderConfig: { sampleRate: 48000, stereo: false, bitrate: 64 },
      });
      await client.publish([audioTrack]);

      // --- Créer et publier la piste vidéo (optionnelle) ---
      let videoTrack: ICameraVideoTrack | null = null;
      if (withVideo) {
        try {
          videoTrack = await AgoraRTC.createCameraVideoTrack();
          await client.publish([videoTrack]);
        } catch (err) {
          console.warn("[MultiCall] Caméra indisponible :", err);
        }
      }

      // --- Timer synced with answered_at ---

      /** Fetch answered_at from DB and use it as timer reference */
      const fetchAnsweredAt = async () => {
        const { data } = await supabase.from("call_history")
          .select("answered_at")
          .eq("channel_name", channelName)
          .in("status", ["active"])
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        if (data?.answered_at) {
          const ref = lineRefs.current.get(lineId);
          if (ref) ref.answeredAt = data.answered_at;
        }
      };

      /** Calculates elapsed from answered_at or falls back to local counter */
      const timer = setInterval(() => {
        const ref = lineRefs.current.get(lineId);
        if (ref?.answeredAt) {
          const elapsed = Math.floor((Date.now() - new Date(ref.answeredAt).getTime()) / 1000);
          setLines(prev => prev.map(l =>
            l.id === lineId && (l.status === "active" || l.status === "on_hold")
              ? { ...l, elapsed: Math.max(0, elapsed) }
              : l
          ));
        } else {
          setLines(prev => prev.map(l =>
            l.id === lineId && (l.status === "active" || l.status === "on_hold")
              ? { ...l, elapsed: l.elapsed + 1 }
              : l
          ));
        }
      }, 1000);

      /** Échantillonne le niveau audio toutes les 200ms */
      const audioLevelTimer = setInterval(() => {
        try {
          const level = audioTrack.getVolumeLevel();
          setLines(prev => prev.map(l =>
            l.id === lineId ? { ...l, audioLevel: Math.round(level * 100) } : l
          ));
        } catch {
          // Piste peut être fermée entre-temps
        }
      }, 200);

      // --- Realtime subscription: video sync + remote hangup detection ---
      const realtimeChannel = supabase
        .channel(`call-sync-${lineId}`)
        .on(
          'postgres_changes',
          {
            event: 'UPDATE',
            schema: 'public',
            table: 'call_history',
            filter: `channel_name=eq.${channelName}`,
          },
          async (payload) => {
            const newRecord = payload.new as Record<string, unknown>;

            // 1. Video sync: remote side toggled video
            if (typeof newRecord.has_video === 'boolean') {
              const currentLine = linesRef.current.find(l => l.id === lineId);
              if (currentLine && newRecord.has_video && !currentLine.isVideoOn) {
                // Remote activated video → auto-subscribe (Agora handles this via user-published)
                // Just update the UI state to indicate video is available
                setLines(prev => prev.map(l =>
                  l.id === lineId ? { ...l, call: { ...l.call, type: "video" } } : l
                ));
              }
            }

            // 2. Timer sync: capture answered_at
            if (newRecord.answered_at && typeof newRecord.answered_at === 'string') {
              const ref = lineRefs.current.get(lineId);
              if (ref) ref.answeredAt = newRecord.answered_at as string;
            }

            // 3. Remote hangup detection
            const status = newRecord.status as string;
            if (['completed', 'missed', 'failed'].includes(status)) {
              const currentLine = linesRef.current.find(l => l.id === lineId);
              if (currentLine && currentLine.status !== "ended") {
                console.log(`[MultiCall] Remote hangup detected on ${channelName}: ${status}`);
                endLineInternal(lineId);
              }
            }
          }
        )
        .subscribe();

      const realtimeCleanup = () => {
        supabase.removeChannel(realtimeChannel);
      };

      // Fetch initial answered_at
      fetchAnsweredAt();

      // Stocker les références internes
      lineRefs.current.set(lineId, {
        client,
        audioTrack,
        videoTrack,
        timer,
        audioLevelTimer,
        recordingResourceId: null,
        recordingSid: null,
        realtimeCleanup,
        answeredAt: null,
      });

      // Passer la ligne en état "active"
      setLines(prev => prev.map(l => l.id === lineId ? {
        ...l,
        status: "active" as const,
        isVideoOn: !!videoTrack,
        remoteUsers: [...client.remoteUsers],
      } : l));

      connectingRef.current.delete(call.id);
      return lineId;
    } catch (err) {
      console.error("[MultiCall] Erreur de connexion :", err);
      connectingRef.current.delete(call.id);
      setLines(prev => prev.filter(l => l.id !== lineId));
      return null;
    }
  }, [holdLine]);

  // -------------------------------------------------------------------------
  // Fin d'une ligne
  // -------------------------------------------------------------------------

  /**
   * Nettoie les ressources Agora d'une ligne (usage interne).
   * Appelé par `endLine` et par le mécanisme d'auto-hangup.
   */
  const cleanupLine = useCallback((lineId: string) => {
    const ref = lineRefs.current.get(lineId);
    if (ref) {
      if (ref.timer) clearInterval(ref.timer);
      if (ref.audioLevelTimer) clearInterval(ref.audioLevelTimer);
      ref.realtimeCleanup?.();
      ref.audioTrack?.close();
      ref.videoTrack?.close();
      ref.client.leave().catch(() => {});
      lineRefs.current.delete(lineId);
    }
  }, []);

  /**
   * Termine une ligne et la supprime de l'affichage.
   * NOTE: Les mises à jour DB (call_history, call_queue, incidents) sont gérées
   * par handleEndLine dans Index.tsx. Ce hook ne fait que le cleanup Agora.
   * Si une ligne était en attente, elle est automatiquement reprise.
   */
  const endLine = useCallback(async (lineId: string) => {
    cleanupLine(lineId);

    setLines(prev => {
      const updated = prev.filter(l => l.id !== lineId);

      // Auto-reprendre la première ligne en attente
      const held = updated.find(l => l.status === "on_hold");
      if (held) {
        const heldRef = lineRefs.current.get(held.id);
        const heldLine = updated.find(l => l.id === held.id);
        if (heldRef?.audioTrack && !heldLine?.isMuted) {
          heldRef.audioTrack.setEnabled(true);
        }
        return updated.map(l =>
          l.id === held.id ? { ...l, status: "active" as const } : l
        );
      }
      return updated;
    });
  }, [cleanupLine]);

  /**
   * Version interne de endLine pour l'auto-hangup (user-left).
   * Identique à endLine mais utilisable dans les callbacks Agora.
   */
  const endLineInternal = useCallback(async (lineId: string) => {
    // Mark call as ended in DB — single source of truth (triggers handle call_queue + incidents)
    const line = linesRef.current.find(l => l.id === lineId);
    if (line) {
      try {
        const { data: { user } } = await supabase.auth.getUser();
        if (user) {
          await supabase.from("users_directory")
            .update({ is_on_call: false, active_call_id: null })
            .eq("auth_user_id", user.id);

          // Fetch answered_at to determine correct status and duration
          const { data: callRecord } = await supabase.from("call_history")
            .select("answered_at")
            .eq("channel_name", line.channelName)
            .in("status", ["ringing", "active"])
            .order("created_at", { ascending: false })
            .limit(1)
            .maybeSingle();

          const wasAnswered = !!callRecord?.answered_at;
          const durationSeconds = wasAnswered
            ? Math.floor((Date.now() - new Date(callRecord.answered_at).getTime()) / 1000)
            : null;

          // Single DB update — on_call_history_status_change trigger auto-syncs call_queue + incidents
          await supabase.from("call_history")
            .update({
              status: wasAnswered ? "completed" : "missed",
              ended_at: new Date().toISOString(),
              ended_by: "remote_hangup",
              duration_seconds: durationSeconds,
            })
            .eq("channel_name", line.channelName)
            .in("status", ["ringing", "active"]);
        }
      } catch (err) {
        console.error("[MultiCall] Erreur sync auto-hangup:", err);
      }
    }

    cleanupLine(lineId);
    setLines(prev => {
      const updated = prev.filter(l => l.id !== lineId);
      const held = updated.find(l => l.status === "on_hold");
      if (held) {
        const heldRef = lineRefs.current.get(held.id);
        const heldLine = updated.find(l => l.id === held.id);
        if (heldRef?.audioTrack && !heldLine?.isMuted) {
          heldRef.audioTrack.setEnabled(true);
        }
        return updated.map(l =>
          l.id === held.id ? { ...l, status: "active" as const } : l
        );
      }
      return updated;
    });
  }, [cleanupLine]);

  /**
   * Termine toutes les lignes actives.
   * Utilisé lors de la déconnexion ou de la fermeture de l'application.
   */
  const endAllLines = useCallback(async () => {
    for (const [, ref] of lineRefs.current.entries()) {
      if (ref.timer) clearInterval(ref.timer);
      if (ref.audioLevelTimer) clearInterval(ref.audioLevelTimer);
      ref.realtimeCleanup?.();
      ref.audioTrack?.close();
      ref.videoTrack?.close();
      await ref.client.leave().catch(() => {});
    }
    lineRefs.current.clear();
    setLines([]);
  }, []);

  // -------------------------------------------------------------------------
  // Contrôles média
  // -------------------------------------------------------------------------

  /**
   * Bascule l'enregistrement via Agora Cloud Recording.
   * Démarre ou arrête l'enregistrement côté serveur.
   */
  const toggleRecording = useCallback(async (lineId: string) => {
    const ref = lineRefs.current.get(lineId);
    const line = linesRef.current.find(l => l.id === lineId);
    if (!ref || !line) return;

    if (line.isRecording) {
      // Stop recording
      if (ref.recordingResourceId && ref.recordingSid) {
        try {
          const { data: stopData } = await supabase.functions.invoke("agora-recording", {
            body: {
              action: "stop",
              channelName: line.channelName,
              resourceId: ref.recordingResourceId,
              sid: ref.recordingSid,
              mode: "mix",
            },
          });
          // Enregistrement arrêté avec succès

          // Save recording entry to DB with real URL from stop response
          const { data: callRecord } = await supabase
            .from("call_history")
            .select("id")
            .eq("channel_name", line.channelName)
            .order("created_at", { ascending: false })
            .limit(1)
            .maybeSingle();

          if (callRecord) {
            const fileUrl = stopData?.fileUrl || `recordings/${line.channelName}/${ref.recordingSid}`;
            await supabase.from("call_recordings").insert({
              call_id: callRecord.id,
              file_url: fileUrl,
              file_type: "audio",
              duration_seconds: line.elapsed,
              agora_resource_id: ref.recordingResourceId,
              agora_sid: ref.recordingSid,
              channel_name: line.channelName,
            });
          }
        } catch (err) {
          console.error("[MultiCall] Erreur arrêt enregistrement:", err);
        }
        ref.recordingResourceId = null;
        ref.recordingSid = null;
      }
      setLines(prev => prev.map(l =>
        l.id === lineId ? { ...l, isRecording: false } : l
      ));
    } else {
      // Start recording: acquire then start
      try {
        const { data: acquireData, error: acquireErr } = await supabase.functions.invoke("agora-recording", {
          body: { action: "acquire", channelName: line.channelName, uid: 0 },
        });
        if (acquireErr) throw acquireErr;

        const resourceId = acquireData?.resourceId;
        if (!resourceId) throw new Error("No resourceId from acquire");

        const { data: startData, error: startErr } = await supabase.functions.invoke("agora-recording", {
          body: { action: "start", channelName: line.channelName, resourceId, mode: "mix" },
        });
        if (startErr) throw startErr;

        ref.recordingResourceId = resourceId;
        ref.recordingSid = startData?.sid || null;

        // Enregistrement cloud démarré

        setLines(prev => prev.map(l =>
          l.id === lineId ? { ...l, isRecording: true } : l
        ));
      } catch (err) {
        console.error("[MultiCall] Erreur démarrage enregistrement:", err);
      }
    }
  }, []);

  /**
   * Bascule le micro (mute/unmute) sur une ligne spécifique.
   * Agit directement sur la piste audio Agora via `setEnabled()`.
   */
  const toggleMute = useCallback(async (lineId: string) => {
    const ref = lineRefs.current.get(lineId);
    if (!ref?.audioTrack) return;

    const line = linesRef.current.find(l => l.id === lineId);
    if (!line) return;

    const newMuted = !line.isMuted;
    await ref.audioTrack.setEnabled(!newMuted);
    setLines(prev => prev.map(l =>
      l.id === lineId ? { ...l, isMuted: newMuted } : l
    ));
  }, []);

  /**
   * Bascule la caméra (on/off) sur une ligne spécifique.
   * Crée ou détruit la piste vidéo Agora et met à jour la publication.
   */
  const toggleVideo = useCallback(async (lineId: string) => {
    const ref = lineRefs.current.get(lineId);
    if (!ref) return;

    const line = linesRef.current.find(l => l.id === lineId);
    if (!line) return;

    if (line.isVideoOn && ref.videoTrack) {
      // Désactiver la vidéo
      await ref.client.unpublish([ref.videoTrack]);
      ref.videoTrack.close();
      ref.videoTrack = null;
      setLines(prev => prev.map(l =>
        l.id === lineId ? { ...l, isVideoOn: false } : l
      ));
    } else {
      // Activer la vidéo
      try {
        const videoTrack = await AgoraRTC.createCameraVideoTrack();
        ref.videoTrack = videoTrack;
        await ref.client.publish([videoTrack]);
        setLines(prev => prev.map(l =>
          l.id === lineId ? { ...l, isVideoOn: true } : l
        ));
      } catch (err) {
        console.error("[MultiCall] Erreur caméra :", err);
      }
    }
  }, []);

  // -------------------------------------------------------------------------
  // Lecture vidéo (pour les composants UI)
  // -------------------------------------------------------------------------

  /** Affiche le flux vidéo local dans un élément DOM */
  const playLocalVideo = useCallback((lineId: string, element: HTMLElement) => {
    const ref = lineRefs.current.get(lineId);
    if (ref?.videoTrack) {
      ref.videoTrack.play(element);
    }
  }, []);

  /** Affiche le flux vidéo d'un utilisateur distant dans un élément DOM */
  const playRemoteVideo = useCallback((lineId: string, uid: number | string, element: HTMLElement) => {
    const ref = lineRefs.current.get(lineId);
    if (!ref) return;
    const user = ref.client.remoteUsers.find(u => u.uid === uid);
    if (user?.videoTrack) {
      user.videoTrack.play(element);
    }
  }, []);

  /**
   * Contrôle la lecture audio des utilisateurs distants sur une ligne.
   * Utilisé pour le bouton « haut-parleur » (speaker on/off).
   *
   * @param lineId  - Identifiant de la ligne
   * @param enabled - true = son activé, false = son coupé
   */
  const setRemoteAudioEnabled = useCallback((lineId: string, enabled: boolean) => {
    const ref = lineRefs.current.get(lineId);
    if (!ref) return;
    for (const user of ref.client.remoteUsers) {
      if (user.audioTrack) {
        if (enabled) {
          user.audioTrack.play();
        } else {
          user.audioTrack.stop();
        }
      }
    }
  }, []);

  // -------------------------------------------------------------------------
  // Propriétés dérivées
  // -------------------------------------------------------------------------

  /** Lignes non terminées */
  const activeLines = lines.filter(l => l.status !== "ended");

  /** Ligne actuellement active (audio non muté) */
  const activeLine = lines.find(l => l.status === "active") ?? null;

  /** Capacité restante pour de nouvelles lignes */
  const hasCapacity = activeLines.length < MAX_LINES;

  /** Au moins une ligne active */
  const isOnCall = activeLines.length > 0;

  return {
    /** Liste des lignes actives (non terminées) */
    lines: activeLines,
    /** Ligne actuellement en communication */
    activeLine,
    /** Possibilité d'ajouter une nouvelle ligne */
    hasCapacity,
    /** Indicateur d'appel en cours */
    isOnCall,

    // Actions
    startLine,
    endLine,
    endAllLines,
    holdLine,
    resumeLine,
    toggleRecording,
    toggleMute,
    toggleVideo,
    playLocalVideo,
    playRemoteVideo,
    setRemoteAudioEnabled,
  };
}
