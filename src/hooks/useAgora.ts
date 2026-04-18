/**
 * ============================================================================
 * useAgora — Hook de gestion des appels audio/vidéo via Agora RTC SDK
 * ============================================================================
 *
 * OPTIMISATIONS POUR 100K+ APPELS/JOUR :
 * - Reconnexion automatique avec backoff exponentiel (3 tentatives)
 * - Notification à l'opérateur en cas de problème réseau
 * - Nettoyage strict des ressources (tracks, intervals, listeners)
 * - Monitoring qualité réseau en temps réel
 *
 * CYCLE DE VIE :
 *   init → joining → joined (audio/video) → leaving → left
 *   En cas de déconnexion : reconnecting → joined | failed
 *
 * Tokens générés automatiquement via Edge Function backend (agora-token).
 * ============================================================================
 */

import { useState, useRef, useCallback, useEffect } from "react";
import AgoraRTC, {
  type IAgoraRTCClient,
  type IMicrophoneAudioTrack,
  type ICameraVideoTrack,
  type IAgoraRTCRemoteUser,
  type NetworkQuality,
} from "agora-rtc-sdk-ng";
import { supabase } from "@/integrations/supabase/client";

const AGORA_APP_ID = "e2e0e5a6ef0d4ce3b2ab9efad48d62cf";

/** Nombre max de tentatives de reconnexion */
const MAX_RECONNECT_ATTEMPTS = 3;

/** Délais de backoff exponentiel (ms) : 1s, 3s, 7s */
const RECONNECT_DELAYS = [1000, 3000, 7000];

export interface AgoraState {
  isJoined: boolean;
  isAudioOn: boolean;
  isVideoOn: boolean;
  isMuted: boolean;
  remoteUsers: IAgoraRTCRemoteUser[];
  localAudioLevel: number;
  networkQuality: NetworkQuality | null;
  error: string | null;
  connecting: boolean;
  /** Indique si une reconnexion est en cours */
  reconnecting: boolean;
  /** Nombre de tentatives de reconnexion effectuées */
  reconnectAttempt: number;
}

const initialState: AgoraState = {
  isJoined: false,
  isAudioOn: false,
  isVideoOn: false,
  isMuted: false,
  remoteUsers: [],
  localAudioLevel: 0,
  networkQuality: null,
  error: null,
  connecting: false,
  reconnecting: false,
  reconnectAttempt: 0,
};

/** Récupérer un token Agora frais depuis l'Edge Function */
async function fetchToken(channelName: string, uid: number = 0): Promise<string> {
  const { data, error } = await supabase.functions.invoke("agora-token", {
    body: { channelName, uid, role: "publisher", expireTime: 3600 },
  });

  if (error) {
    console.error("[Agora] Token fetch error:", error);
    throw new Error("Impossible de générer le token Agora");
  }

  return data.token;
}

export interface AgoraControls {
  joinAudio: (channelName: string) => Promise<void>;
  joinVideo: (channelName: string) => Promise<void>;
  leave: () => Promise<void>;
  toggleMute: () => Promise<void>;
  toggleVideo: () => Promise<void>;
  playRemoteVideo: (uid: number | string, element: HTMLElement) => void;
  playLocalVideo: (element: HTMLElement) => void;
}

export function useAgora(): [AgoraState, AgoraControls] {
  const [state, setState] = useState<AgoraState>(initialState);

  const clientRef = useRef<IAgoraRTCClient | null>(null);
  const localAudioRef = useRef<IMicrophoneAudioTrack | null>(null);
  const localVideoRef = useRef<ICameraVideoTrack | null>(null);
  const audioLevelInterval = useRef<ReturnType<typeof setInterval> | null>(null);

  // Références pour la reconnexion
  const currentChannelRef = useRef<string | null>(null);
  const reconnectTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Nettoyage à la destruction du composant
  useEffect(() => {
    return () => {
      if (audioLevelInterval.current) clearInterval(audioLevelInterval.current);
      if (reconnectTimeoutRef.current) clearTimeout(reconnectTimeoutRef.current);
      localAudioRef.current?.close();
      localVideoRef.current?.close();
      clientRef.current?.leave().catch(() => {});
    };
  }, []);

  /**
   * Tentative de reconnexion avec backoff exponentiel
   * Appelé automatiquement quand la connexion est perdue
   */
  const attemptReconnect = useCallback(async (channelName: string, attempt: number) => {
    if (attempt >= MAX_RECONNECT_ATTEMPTS) {
      console.error("[Agora] Max reconnection attempts reached");
      setState(prev => ({
        ...prev,
        reconnecting: false,
        error: "Connexion perdue — impossible de reconnecter après 3 tentatives",
      }));
      return;
    }

    const delay = RECONNECT_DELAYS[attempt] || 7000;
    // Tentative de reconnexion avec backoff exponentiel

    setState(prev => ({ ...prev, reconnecting: true, reconnectAttempt: attempt + 1 }));

    reconnectTimeoutRef.current = setTimeout(async () => {
      try {
        const client = clientRef.current;
        if (!client) return;

        // Récupérer un nouveau token
        const token = await fetchToken(channelName);
        await client.join(AGORA_APP_ID, channelName, token, null);

        // Republier le track audio si disponible
        if (localAudioRef.current) {
          await client.publish([localAudioRef.current]);
        }

        // Reconnexion réussie
        setState(prev => ({
          ...prev,
          isJoined: true,
          reconnecting: false,
          reconnectAttempt: 0,
          error: null,
          remoteUsers: [...client.remoteUsers],
        }));
      } catch (err) {
        console.warn(`[Agora] Reconnexion tentative ${attempt + 1} échouée:`, err);
        attemptReconnect(channelName, attempt + 1);
      }
    }, delay);
  }, []);

  /** Créer ou récupérer le client Agora avec gestion de reconnexion */
  const getOrCreateClient = useCallback(() => {
    if (!clientRef.current) {
      const client = AgoraRTC.createClient({ mode: "rtc", codec: "vp8" });

      // Souscrire aux flux distants automatiquement
      client.on("user-published", async (user, mediaType) => {
        try {
          await client.subscribe(user, mediaType);
          console.log(`[Agora] Subscribed to ${mediaType} of uid=${user.uid}`);
          if (mediaType === "audio") {
            try {
              user.audioTrack?.play();
              console.log(`[Agora] Playing remote audio uid=${user.uid}`);
            } catch (playErr) {
              console.error(`[Agora] audioTrack.play() failed uid=${user.uid}:`, playErr);
              setState(prev => ({ ...prev, error: "Audio bloqué — cliquez sur 'Activer audio'" }));
            }
          }
        } catch (subErr) {
          console.error(`[Agora] Subscribe failed uid=${user.uid} mediaType=${mediaType}:`, subErr);
        }
        setState(prev => ({ ...prev, remoteUsers: [...client.remoteUsers] }));
      });

      client.on("user-unpublished", () => {
        setState(prev => ({ ...prev, remoteUsers: [...client.remoteUsers] }));
      });

      client.on("user-left", () => {
        setState(prev => ({ ...prev, remoteUsers: [...client.remoteUsers] }));
      });

      // Monitoring qualité réseau
      client.on("network-quality", (stats) => {
        setState(prev => ({ ...prev, networkQuality: stats }));
      });

      // === RECONNEXION AUTOMATIQUE ===
      client.on("connection-state-change", (curState, prevState) => {
        // Transition d'état de connexion Agora

        if (curState === "DISCONNECTED" && prevState === "CONNECTED") {
          // Connexion perdue — tenter de reconnecter
          const channel = currentChannelRef.current;
          if (channel) {
            setState(prev => ({ ...prev, isJoined: false, error: "Connexion perdue, reconnexion en cours..." }));
            attemptReconnect(channel, 0);
          }
        } else if (curState === "CONNECTED") {
          setState(prev => ({ ...prev, reconnecting: false, reconnectAttempt: 0, error: null }));
        }
      });

      client.enableAudioVolumeIndicator();
      clientRef.current = client;
    }
    return clientRef.current;
  }, [attemptReconnect]);

  /** Rejoindre un canal audio */
  const joinAudio = useCallback(async (channelName: string) => {
    setState(prev => ({ ...prev, connecting: true, error: null }));
    try {
      const client = getOrCreateClient();
      const token = await fetchToken(channelName);
      const uid = await client.join(AGORA_APP_ID, channelName, token, null);
      currentChannelRef.current = channelName;
      // Canal audio rejoint

      const audioTrack = await AgoraRTC.createMicrophoneAudioTrack({
        AEC: true,   // Echo cancellation
        AGC: true,   // Auto gain control
        ANS: true,   // Noise suppression
      });
      localAudioRef.current = audioTrack;
      await client.publish([audioTrack]);

      // ⚠️ FIX RACE CONDITION : si le citoyen a publié son audio AVANT
      // que nous rejoignions le canal, l'event "user-published" ne sera
      // jamais émis pour nous. On souscrit donc manuellement à toutes
      // les pistes déjà présentes dans client.remoteUsers.
      console.log(`[Agora] Joined channel "${channelName}" — ${client.remoteUsers.length} remote user(s) déjà présent(s)`);
      for (const remoteUser of client.remoteUsers) {
        if (remoteUser.hasAudio) {
          try {
            await client.subscribe(remoteUser, "audio");
            try {
              remoteUser.audioTrack?.play();
              console.log(`[Agora] [catch-up] Playing audio uid=${remoteUser.uid}`);
            } catch (playErr) {
              console.error(`[Agora] [catch-up] play() failed uid=${remoteUser.uid}:`, playErr);
              setState(prev => ({ ...prev, error: "Audio bloqué — cliquez sur 'Activer audio'" }));
            }
          } catch (subErr) {
            console.error(`[Agora] [catch-up] subscribe failed uid=${remoteUser.uid}:`, subErr);
          }
        }
        if (remoteUser.hasVideo) {
          try { await client.subscribe(remoteUser, "video"); } catch {}
        }
      }

      // Monitoring du niveau audio local (toutes les 200ms)
      audioLevelInterval.current = setInterval(() => {
        const level = audioTrack.getVolumeLevel();
        setState(prev => ({ ...prev, localAudioLevel: Math.round(level * 100) }));
      }, 200);

      setState(prev => ({
        ...prev,
        isJoined: true,
        isAudioOn: true,
        isMuted: false,
        connecting: false,
        remoteUsers: [...client.remoteUsers],
      }));
    } catch (err: any) {
      console.error("[Agora] Join error:", err);
      setState(prev => ({
        ...prev,
        connecting: false,
        error: err.message || "Erreur de connexion Agora",
      }));
    }
  }, [getOrCreateClient]);

  /** Rejoindre un canal vidéo (audio + vidéo) */
  const joinVideo = useCallback(async (channelName: string) => {
    setState(prev => ({ ...prev, connecting: true, error: null }));
    try {
      const client = getOrCreateClient();

      if (!state.isJoined) {
        const token = await fetchToken(channelName);
        const uid = await client.join(AGORA_APP_ID, channelName, token, null);
        currentChannelRef.current = channelName;
        console.log(`[Agora] Joined video channel "${channelName}" — ${client.remoteUsers.length} remote user(s) déjà présent(s)`);

        // Catch-up subscribe pour les pistes déjà publiées
        for (const remoteUser of client.remoteUsers) {
          if (remoteUser.hasAudio) {
            try {
              await client.subscribe(remoteUser, "audio");
              try { remoteUser.audioTrack?.play(); } catch (e) {
                console.error(`[Agora] [catch-up video] play() failed:`, e);
                setState(prev => ({ ...prev, error: "Audio bloqué — cliquez sur 'Activer audio'" }));
              }
            } catch (e) { console.error(`[Agora] [catch-up video] subscribe audio failed:`, e); }
          }
          if (remoteUser.hasVideo) {
            try { await client.subscribe(remoteUser, "video"); } catch (e) {
              console.error(`[Agora] [catch-up video] subscribe video failed:`, e);
            }
          }
        }
      }

      if (!localAudioRef.current) {
        const audioTrack = await AgoraRTC.createMicrophoneAudioTrack({
          AEC: true, AGC: true, ANS: true,
        });
        localAudioRef.current = audioTrack;
        await client.publish([audioTrack]);

        audioLevelInterval.current = setInterval(() => {
          const level = audioTrack.getVolumeLevel();
          setState(prev => ({ ...prev, localAudioLevel: Math.round(level * 100) }));
        }, 200);
      }

      const videoTrack = await AgoraRTC.createCameraVideoTrack();
      localVideoRef.current = videoTrack;
      await client.publish([videoTrack]);

      setState(prev => ({
        ...prev,
        isJoined: true,
        isAudioOn: true,
        isVideoOn: true,
        isMuted: false,
        connecting: false,
        remoteUsers: [...client.remoteUsers],
      }));
    } catch (err: any) {
      console.error("[Agora] Video join error:", err);
      setState(prev => ({
        ...prev,
        connecting: false,
        error: err.message || "Erreur vidéo Agora",
      }));
    }
  }, [getOrCreateClient, state.isJoined]);

  /** Quitter le canal et libérer toutes les ressources */
  const leave = useCallback(async () => {
    try {
      // Annuler toute reconnexion en cours
      if (reconnectTimeoutRef.current) {
        clearTimeout(reconnectTimeoutRef.current);
        reconnectTimeoutRef.current = null;
      }

      // Nettoyer le monitoring audio
      if (audioLevelInterval.current) {
        clearInterval(audioLevelInterval.current);
        audioLevelInterval.current = null;
      }

      // Fermer les tracks (libère micro/caméra)
      localAudioRef.current?.close();
      localVideoRef.current?.close();
      localAudioRef.current = null;
      localVideoRef.current = null;

      // Quitter le canal Agora
      await clientRef.current?.leave();
      currentChannelRef.current = null;
      // Canal quitté, ressources libérées
    } catch (err) {
      console.error("[Agora] Leave error:", err);
    }
    setState(initialState);
  }, []);

  /** Toggle mute/unmute du micro */
  const toggleMute = useCallback(async () => {
    const track = localAudioRef.current;
    if (!track) return;
    const newMuted = !state.isMuted;
    await track.setEnabled(!newMuted);
    setState(prev => ({ ...prev, isMuted: newMuted }));
  }, [state.isMuted]);

  /** Toggle caméra on/off */
  const toggleVideo = useCallback(async () => {
    const client = clientRef.current;
    if (!client || !state.isJoined) return;

    if (state.isVideoOn && localVideoRef.current) {
      await client.unpublish([localVideoRef.current]);
      localVideoRef.current.close();
      localVideoRef.current = null;
      setState(prev => ({ ...prev, isVideoOn: false }));
    } else {
      try {
        const videoTrack = await AgoraRTC.createCameraVideoTrack();
        localVideoRef.current = videoTrack;
        await client.publish([videoTrack]);
        setState(prev => ({ ...prev, isVideoOn: true }));
      } catch (err: any) {
        console.error("[Agora] Camera error:", err);
        setState(prev => ({ ...prev, error: "Impossible d'accéder à la caméra" }));
      }
    }
  }, [state.isJoined, state.isVideoOn]);

  /** Afficher la vidéo d'un participant distant */
  const playRemoteVideo = useCallback((uid: number | string, element: HTMLElement) => {
    const client = clientRef.current;
    if (!client) return;
    const user = client.remoteUsers.find(u => u.uid === uid);
    if (user?.videoTrack) {
      user.videoTrack.play(element);
    }
  }, []);

  /** Afficher la vidéo locale */
  const playLocalVideo = useCallback((element: HTMLElement) => {
    if (localVideoRef.current) {
      localVideoRef.current.play(element);
    }
  }, []);

  return [
    state,
    { joinAudio, joinVideo, leave, toggleMute, toggleVideo, playRemoteVideo, playLocalVideo },
  ];
}
