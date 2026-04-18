/**
 * =============================================================================
 * TranscriptionPanel — Transcription temps réel de l'APPELANT (par défaut)
 * =============================================================================
 *
 * Par défaut, transcrit UNIQUEMENT l'audio de l'appelant distant (Agora RTC).
 * La transcription du micro opérateur est disponible via un toggle optionnel
 * (désactivée par défaut) pour les cas où on veut aussi capturer ce que
 * l'opérateur dit.
 *
 * ARCHITECTURE :
 * - callerScribe   : alimenté par l'audio Agora distant (sendAudio manuel)
 * - operatorScribe : optionnel, connecté au micro local en mode VAD
 *
 * FLUX APPELANT :
 *   Agora remoteUser.audioTrack
 *     → getMediaStreamTrack()
 *     → Web Audio API (MediaStreamSource → ScriptProcessor)
 *     → Float32 → Int16 PCM → Base64
 *     → callerScribe.sendAudio()
 *
 * L'enregistrement audio complet (citoyen + opérateur) reste géré
 * indépendamment par le bouton REC (cloud recording Agora).
 *
 * @module TranscriptionPanel
 * =============================================================================
 */

import { useState, useCallback, useEffect, useRef } from "react";
import { useScribe, CommitStrategy, AudioFormat } from "@elevenlabs/react";
import { supabase } from "@/integrations/supabase/client";
import type { IAgoraRTCRemoteUser } from "agora-rtc-sdk-ng";
import {
  Languages, Mic, MicOff, X, ChevronDown, Globe,
  Download, Maximize2, Minimize2, User, Headphones,
} from "lucide-react";
import { cn } from "@/lib/utils";

// ---------------------------------------------------------------------------
// Types & Configuration
// ---------------------------------------------------------------------------

interface TranscriptionPanelProps {
  callId: string;
  callerName: string;
  operatorName?: string;
  incidentId?: string;
  operatorId?: string;
  remoteUsers?: IAgoraRTCRemoteUser[];
  onClose: () => void;
  expanded?: boolean;
  onToggleExpand?: () => void;
}

type SupportedLang = "auto" | "fra" | "lingala" | "swa" | "eng";

const LANGUAGES: { code: SupportedLang; label: string; flag: string; scribeCode: string; description: string }[] = [
  { code: "auto", label: "Détection auto", flag: "🌍", scribeCode: "fra", description: "Détection automatique" },
  { code: "fra", label: "Français", flag: "🇫🇷", scribeCode: "fra", description: "Français standard" },
  { code: "lingala", label: "Lingala", flag: "🇨🇩", scribeCode: "fra", description: "Lingala" },
  { code: "swa", label: "Swahili", flag: "🇨🇩", scribeCode: "swa", description: "Kiswahili" },
  { code: "eng", label: "English", flag: "🇬🇧", scribeCode: "eng", description: "Anglais" },
];

interface TranscriptEntry {
  id: string;
  text: string;
  timestamp: Date;
  isFinal: boolean;
  speaker: "operator" | "caller" | "unknown";
  speakerName?: string;
  savedToDb?: boolean;
}

// ---------------------------------------------------------------------------
// Utilitaires
// ---------------------------------------------------------------------------

function sanitizeTranscript(text: string): string {
  return text
    .replace(/[^\u0000-\u024F\u1E00-\u1EFF\u2000-\u206F\u2070-\u209F\u20A0-\u20CF\u2100-\u214F\u2200-\u22FF\uFE00-\uFE0F\s.,;:!?'"()\-–—…·•\d]/g, "")
    .trim();
}

function float32ToBase64PCM16(float32: Float32Array): string {
  const int16 = new Int16Array(float32.length);
  for (let i = 0; i < float32.length; i++) {
    const s = Math.max(-1, Math.min(1, float32[i]));
    int16[i] = s < 0 ? s * 0x8000 : s * 0x7FFF;
  }
  const bytes = new Uint8Array(int16.buffer);
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

// ---------------------------------------------------------------------------
// Composant
// ---------------------------------------------------------------------------

export function TranscriptionPanel({
  callId,
  callerName,
  operatorName = "Opérateur",
  incidentId,
  operatorId,
  remoteUsers = [],
  onClose,
  expanded = false,
  onToggleExpand,
}: TranscriptionPanelProps) {
  const [selectedLang, setSelectedLang] = useState<SupportedLang>("auto");
  const [showLangPicker, setShowLangPicker] = useState(false);
  const [transcripts, setTranscripts] = useState<TranscriptEntry[]>([]);
  const [isConnected, setIsConnected] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [historyLoaded, setHistoryLoaded] = useState(false);
  /** Toggle : transcrire aussi le micro opérateur (désactivé par défaut) */
  const [transcribeOperator, setTranscribeOperator] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const entryIdCounter = useRef(0);

  const [sessionStartTime, setSessionStartTime] = useState<number | null>(null);
  const [sessionElapsed, setSessionElapsed] = useState(0);
  const reconnectCountRef = useRef(0);
  const maxReconnects = 5;

  const audioContextRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const sourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const muteGainRef = useRef<GainNode | null>(null);
  const callerConnectedRef = useRef(false);
  const operatorConnectedRef = useRef(false);

  useEffect(() => {
    if (!sessionStartTime) { setSessionElapsed(0); return; }
    const interval = setInterval(() => {
      setSessionElapsed(Math.floor((Date.now() - sessionStartTime) / 1000));
    }, 1000);
    return () => clearInterval(interval);
  }, [sessionStartTime]);

  // -------------------------------------------------------------------------
  // Chargement historique depuis la DB
  // -------------------------------------------------------------------------

  useEffect(() => {
    if (historyLoaded) return;
    setHistoryLoaded(true);

    supabase
      .from("call_transcriptions")
      .select("*")
      .eq("call_id", callId)
      .eq("is_final", true)
      .order("timestamp_ms", { ascending: true })
      .then(({ data }) => {
        if (data && data.length > 0) {
          const history: TranscriptEntry[] = data.map((row: any) => ({
            id: `db-${row.id}`,
            text: row.content,
            timestamp: new Date(row.created_at),
            isFinal: true,
            speaker: row.speaker as "operator" | "caller" | "unknown",
            speakerName: row.operator_name || null,
            savedToDb: true,
          }));
          setTranscripts(prev => [...history, ...prev]);
        }
      });
  }, [callId, historyLoaded]);

  // -------------------------------------------------------------------------
  // Realtime : nouvelles transcriptions (autres opérateurs)
  // -------------------------------------------------------------------------

  useEffect(() => {
    const channel = supabase
      .channel(`transcriptions-${callId}-${Date.now()}-${Math.random().toString(36).slice(2,7)}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "call_transcriptions",
          filter: `call_id=eq.${callId}`,
        },
        (payload) => {
          const row = payload.new as any;
          if (row.operator_id === operatorId) return;
          setTranscripts(prev => {
            const exists = prev.some(t => t.id === `db-${row.id}`);
            if (exists) return prev;
            return [
              ...prev,
              {
                id: `db-${row.id}`,
                text: row.content,
                timestamp: new Date(row.created_at),
                isFinal: true,
                speaker: row.speaker as "operator" | "caller" | "unknown",
                speakerName: row.operator_name || null,
                savedToDb: true,
              },
            ];
          });
        }
      )
      .subscribe();

    return () => { supabase.removeChannel(channel); };
  }, [callId, operatorId]);

  // -------------------------------------------------------------------------
  // Sauvegarde DB
  // -------------------------------------------------------------------------

  const saveToDb = useCallback(
    async (text: string, speaker: "operator" | "caller" | "unknown", lang: string, spkName?: string) => {
      try {
        await supabase.from("call_transcriptions").insert({
          call_id: callId,
          incident_id: incidentId || null,
          speaker,
          content: text,
          language: lang,
          is_final: true,
          operator_id: operatorId || null,
          operator_name: spkName || (speaker === "operator" ? operatorName : callerName),
          timestamp_ms: Date.now(),
        });
      } catch (err) {
        console.error("[Transcription] Erreur sauvegarde DB:", err);
      }
    },
    [callId, incidentId, operatorId, operatorName, callerName]
  );

  const actualScribeCode = LANGUAGES.find(l => l.code === selectedLang)?.scribeCode || "fra";

  // -------------------------------------------------------------------------
  // Scribe #1 — Appelant (audio distant Agora) — TOUJOURS ACTIF
  // -------------------------------------------------------------------------

  const callerScribe = useScribe({
    modelId: "scribe_v2_realtime",
    commitStrategy: CommitStrategy.VAD,
    languageCode: actualScribeCode,
    onPartialTranscript: (data) => {
      const text = sanitizeTranscript(data.text || "");
      if (!text) return;
      setTranscripts(prev => {
        const last = prev[prev.length - 1];
        if (last && !last.isFinal && last.speaker === "caller") {
          return prev.map((t, i) => i === prev.length - 1 ? { ...t, text } : t);
        }
        return [
          ...prev,
          {
            id: `caller-partial-${entryIdCounter.current++}`,
            text,
            timestamp: new Date(),
            isFinal: false,
            speaker: "caller",
            speakerName: callerName,
          },
        ];
      });
    },
    onCommittedTranscript: (data) => {
      const text = sanitizeTranscript(data.text || "");
      if (!text) return;
      setTranscripts(prev => {
        const filtered = prev.filter(t => !(t.speaker === "caller" && !t.isFinal));
        return [
          ...filtered,
          {
            id: `caller-final-${entryIdCounter.current++}`,
            text,
            timestamp: new Date(),
            isFinal: true,
            speaker: "caller",
            speakerName: callerName,
          },
        ];
      });
      saveToDb(text, "caller", selectedLang, callerName);
    },
  });

  // -------------------------------------------------------------------------
  // Scribe #2 — Opérateur (micro local) — OPTIONNEL
  // -------------------------------------------------------------------------

  const operatorScribe = useScribe({
    modelId: "scribe_v2_realtime",
    commitStrategy: CommitStrategy.VAD,
    languageCode: actualScribeCode,
    onPartialTranscript: (data) => {
      const text = sanitizeTranscript(data.text || "");
      if (!text) return;
      setTranscripts(prev => {
        const last = prev[prev.length - 1];
        if (last && !last.isFinal && last.speaker === "operator") {
          return prev.map((t, i) => i === prev.length - 1 ? { ...t, text } : t);
        }
        return [
          ...prev,
          {
            id: `op-partial-${entryIdCounter.current++}`,
            text,
            timestamp: new Date(),
            isFinal: false,
            speaker: "operator",
            speakerName: operatorName,
          },
        ];
      });
    },
    onCommittedTranscript: (data) => {
      const text = sanitizeTranscript(data.text || "");
      if (!text) return;
      setTranscripts(prev => {
        const filtered = prev.filter(t => !(t.speaker === "operator" && !t.isFinal));
        return [
          ...filtered,
          {
            id: `op-final-${entryIdCounter.current++}`,
            text,
            timestamp: new Date(),
            isFinal: true,
            speaker: "operator",
            speakerName: operatorName,
          },
        ];
      });
      saveToDb(text, "operator", selectedLang, operatorName);
    },
  });

  // -------------------------------------------------------------------------
  // Capture audio distant Agora → callerScribe.sendAudio()
  // -------------------------------------------------------------------------

  const startRemoteAudioCapture = useCallback(async () => {
    const remoteUser = remoteUsers.find(u => u.audioTrack);
    if (!remoteUser?.audioTrack) {
      console.warn("[Transcription] Aucune piste audio distante disponible");
      return;
    }

    try {
      const mediaStreamTrack = remoteUser.audioTrack.getMediaStreamTrack();
      if (!mediaStreamTrack) {
        console.warn("[Transcription] MediaStreamTrack distant indisponible");
        return;
      }

      const mediaStream = new MediaStream([mediaStreamTrack]);
      // ⚠️ Ne PAS forcer sampleRate=16000 : certains navigateurs ignorent
      // ce paramètre et restent à 48000 Hz, ce qui désynchronise totalement
      // le format envoyé à ElevenLabs (PCM_16000 attendu).
      // On utilise le sampleRate natif puis on rééchantillonne en JS vers 16000.
      const AudioCtxCtor = (window as any).AudioContext || (window as any).webkitAudioContext;
      const audioContext: AudioContext = new AudioCtxCtor();
      audioContextRef.current = audioContext;

      // FIX 1 : Forcer le réveil de l'AudioContext (politique anti-autoplay)
      if (audioContext.state === "suspended") {
        try {
          await audioContext.resume();
          console.log("[Transcription] AudioContext réveillé avec succès.");
        } catch (e) {
          console.warn("[Transcription] Impossible de réveiller AudioContext:", e);
        }
      }

      const nativeSampleRate = audioContext.sampleRate;
      const TARGET_SAMPLE_RATE = 16000;
      const ratio = nativeSampleRate / TARGET_SAMPLE_RATE;
      console.log(`[Transcription] Pipeline audio appelant: native=${nativeSampleRate}Hz → target=${TARGET_SAMPLE_RATE}Hz, ratio=${ratio.toFixed(3)}`);

      const source = audioContext.createMediaStreamSource(mediaStream);
      // Buffer augmenté à 8192 pour éviter les coupures WebSocket
      const processor = audioContext.createScriptProcessor(8192, 1, 1);
      const muteGain = audioContext.createGain();
      muteGain.gain.value = 0;

      sourceRef.current = source;
      processorRef.current = processor;
      muteGainRef.current = muteGain;

      source.connect(processor);
      processor.connect(muteGain);
      muteGain.connect(audioContext.destination);

      let logCounter = 0;
      processor.onaudioprocess = (event) => {
        if (!callerConnectedRef.current) return;
        const pcmData = event.inputBuffer.getChannelData(0);

        // Détection signal permissive (téléphone GSM = signal faible)
        let hasSound = false;
        for (let i = 0; i < pcmData.length; i += 50) {
          if (Math.abs(pcmData[i]) > 0.005) { hasSound = true; break; }
        }
        if (!hasSound) return;

        // Rééchantillonnage linéaire vers 16 kHz si nécessaire
        let resampled: Float32Array;
        if (Math.abs(ratio - 1) < 0.01) {
          resampled = pcmData;
        } else {
          const outLength = Math.floor(pcmData.length / ratio);
          resampled = new Float32Array(outLength);
          for (let i = 0; i < outLength; i++) {
            const srcIdx = i * ratio;
            const idx0 = Math.floor(srcIdx);
            const idx1 = Math.min(idx0 + 1, pcmData.length - 1);
            const frac = srcIdx - idx0;
            resampled[i] = pcmData[idx0] * (1 - frac) + pcmData[idx1] * frac;
          }
        }

        // Log de diagnostic (1 fois sur 50 ≈ toutes les ~6s)
        if (++logCounter % 50 === 0) {
          let max = 0;
          for (let i = 0; i < resampled.length; i++) {
            const a = Math.abs(resampled[i]);
            if (a > max) max = a;
          }
          console.log(`[Transcription] Audio appelant envoyé: ${resampled.length} samples, max=${max.toFixed(3)}`);
        }

        try {
          // FIX 2 : Conversion PCM 16-bit forcée en Little-Endian via DataView
          const buffer = new ArrayBuffer(resampled.length * 2);
          const view = new DataView(buffer);
          for (let i = 0; i < resampled.length; i++) {
            const s = Math.max(-1, Math.min(1, resampled[i]));
            view.setInt16(i * 2, s < 0 ? s * 0x8000 : s * 0x7FFF, true);
          }
          const bytes = new Uint8Array(buffer);
          let binary = "";
          const len = bytes.byteLength;
          for (let i = 0; i < len; i++) binary += String.fromCharCode(bytes[i]);
          callerScribe.sendAudio(window.btoa(binary));
        } catch (err) {
          // Scribe déconnecté entre-temps
        }
      };
    } catch (err) {
      console.error("[Transcription] Erreur capture audio distant:", err);
    }
  }, [remoteUsers, callerScribe]);

  const stopRemoteAudioCapture = useCallback(() => {
    if (processorRef.current) {
      processorRef.current.onaudioprocess = null;
      processorRef.current.disconnect();
      processorRef.current = null;
    }
    if (sourceRef.current) {
      sourceRef.current.disconnect();
      sourceRef.current = null;
    }
    if (muteGainRef.current) {
      muteGainRef.current.disconnect();
      muteGainRef.current = null;
    }
    if (audioContextRef.current && audioContextRef.current.state !== "closed") {
      audioContextRef.current.close().catch(() => {});
      audioContextRef.current = null;
    }
  }, []);

  // Auto-(re)démarrage de la capture quand un utilisateur distant publie son audio
  useEffect(() => {
    if (!isConnected || !callerConnectedRef.current) return;
    const remoteWithAudio = remoteUsers.find(u => u.audioTrack);
    if (!remoteWithAudio) return;

    // Redémarrer le pipeline avec la piste à jour
    stopRemoteAudioCapture();
    const timer = setTimeout(() => startRemoteAudioCapture(), 200);
    return () => clearTimeout(timer);
  }, [remoteUsers, isConnected, startRemoteAudioCapture, stopRemoteAudioCapture]);

  useEffect(() => {
    return () => { stopRemoteAudioCapture(); };
  }, [stopRemoteAudioCapture]);

  // -------------------------------------------------------------------------
  // Gestion du toggle "Transcrire l'opérateur"
  // -------------------------------------------------------------------------

  const connectOperatorScribe = useCallback(async () => {
    if (operatorConnectedRef.current) return;
    try {
      const { data, error: tokenErr } = await supabase.functions.invoke("elevenlabs-scribe-token");
      if (tokenErr || !data?.token) {
        console.warn("[Transcription] Token opérateur indisponible");
        return;
      }
      await operatorScribe.connect({
        token: data.token,
        microphone: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      operatorConnectedRef.current = true;
    } catch (err) {
      console.error("[Transcription] Connexion opérateur échouée:", err);
    }
  }, [operatorScribe]);

  const disconnectOperatorScribe = useCallback(() => {
    if (!operatorConnectedRef.current) return;
    try { operatorScribe.disconnect(); } catch {}
    operatorConnectedRef.current = false;
  }, [operatorScribe]);

  // Quand le toggle change pendant une session active
  useEffect(() => {
    if (!isConnected) return;
    if (transcribeOperator) {
      connectOperatorScribe();
    } else {
      disconnectOperatorScribe();
    }
  }, [transcribeOperator, isConnected, connectOperatorScribe, disconnectOperatorScribe]);

  // -------------------------------------------------------------------------
  // Auto-scroll
  // -------------------------------------------------------------------------

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [transcripts]);

  // -------------------------------------------------------------------------
  // Start / Stop
  // -------------------------------------------------------------------------

  const handleStart = useCallback(async () => {
    setConnecting(true);
    setError(null);
    try {
      // 1. Token + connexion scribe APPELANT (toujours)
      const { data: callerTokenData, error: callerErr } = await supabase.functions.invoke("elevenlabs-scribe-token");
      if (callerErr || !callerTokenData?.token) {
        throw new Error(callerErr?.message || "Token appelant indisponible");
      }
      await callerScribe.connect({
        token: callerTokenData.token,
        audioFormat: AudioFormat.PCM_16000,
        sampleRate: 16000,
      });
      callerConnectedRef.current = true;

      // Démarrer la capture si une piste distante est déjà publiée
      if (remoteUsers.some(u => u.audioTrack)) {
        setTimeout(() => startRemoteAudioCapture(), 300);
      }

      // 2. Si toggle opérateur activé → connecter aussi le micro
      if (transcribeOperator) {
        await connectOperatorScribe();
      }

      setIsConnected(true);
      setSessionStartTime(Date.now());
      reconnectCountRef.current = 0;
    } catch (err: any) {
      console.error("[Transcription] Erreur de connexion:", err);
      setError(err.message || "Erreur de connexion");
      callerConnectedRef.current = false;
    } finally {
      setConnecting(false);
    }
  }, [callerScribe, remoteUsers, startRemoteAudioCapture, transcribeOperator, connectOperatorScribe]);

  const handleStop = useCallback(() => {
    try { callerScribe.disconnect(); } catch {}
    callerConnectedRef.current = false;
    disconnectOperatorScribe();
    stopRemoteAudioCapture();
    setIsConnected(false);
    setSessionStartTime(null);
  }, [callerScribe, disconnectOperatorScribe, stopRemoteAudioCapture]);

  // -------------------------------------------------------------------------
  // Auto-reconnect avant expiration (14 min)
  // -------------------------------------------------------------------------

  useEffect(() => {
    if (!isConnected || !sessionStartTime) return;
    const RECONNECT_AT_MS = 14 * 60 * 1000;
    const elapsed = Date.now() - sessionStartTime;
    const timeUntilReconnect = RECONNECT_AT_MS - elapsed;
    if (timeUntilReconnect <= 0) return;

    const timer = setTimeout(async () => {
      if (!isConnected) return;
      if (reconnectCountRef.current >= maxReconnects) {
        setError("Limite de reconnexions atteinte. Redémarrez manuellement.");
        return;
      }
      reconnectCountRef.current++;

      try { callerScribe.disconnect(); } catch {}
      callerConnectedRef.current = false;
      disconnectOperatorScribe();
      stopRemoteAudioCapture();

      try {
        const { data: callerTokenData } = await supabase.functions.invoke("elevenlabs-scribe-token");
        if (callerTokenData?.token) {
          await callerScribe.connect({
            token: callerTokenData.token,
            audioFormat: AudioFormat.PCM_16000,
            sampleRate: 16000,
          });
          callerConnectedRef.current = true;
          if (remoteUsers.some(u => u.audioTrack)) {
            setTimeout(() => startRemoteAudioCapture(), 300);
          }
        }
        if (transcribeOperator) {
          await connectOperatorScribe();
        }
        setSessionStartTime(Date.now());
      } catch (err) {
        console.error("[Transcription] Auto-reconnect échoué:", err);
        setError("Reconnexion échouée — cliquez Démarrer pour relancer");
        setIsConnected(false);
        setSessionStartTime(null);
      }
    }, timeUntilReconnect);

    return () => clearTimeout(timer);
  }, [isConnected, sessionStartTime, callerScribe, remoteUsers, startRemoteAudioCapture, stopRemoteAudioCapture, transcribeOperator, connectOperatorScribe, disconnectOperatorScribe]);

  // -------------------------------------------------------------------------
  // Export
  // -------------------------------------------------------------------------

  const handleExport = useCallback(() => {
    const finalTexts = transcripts.filter(t => t.isFinal);
    if (finalTexts.length === 0) return;
    const content = finalTexts
      .map(t => {
        const name = t.speakerName || (t.speaker === "operator" ? operatorName : callerName);
        const time = t.timestamp.toLocaleTimeString("fr-FR", {
          hour: "2-digit", minute: "2-digit", second: "2-digit",
        });
        return `[${time}] [${name}] ${t.text}`;
      })
      .join("\n");

    const blob = new Blob(
      [`Transcription — ${callerName} — ${callId}\n${"=".repeat(50)}\n\n${content}`],
      { type: "text/plain" }
    );
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `transcription-${callId}-${Date.now()}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  }, [transcripts, callerName, operatorName, callId]);

  // -------------------------------------------------------------------------
  // Helpers
  // -------------------------------------------------------------------------

  const currentLang = LANGUAGES.find(l => l.code === selectedLang)!;

  const getSpeakerInfo = (speaker: string, storedName?: string) => {
    if (speaker === "operator") {
      const displayName = storedName || operatorName;
      return { label: displayName, icon: Headphones, color: "text-primary", bg: "bg-primary/10" };
    }
    if (speaker === "caller") {
      const displayName = storedName || callerName;
      return { label: displayName, icon: User, color: "text-warning", bg: "bg-warning/10" };
    }
    return { label: "Inconnu", icon: User, color: "text-muted-foreground", bg: "bg-muted" };
  };

  // -------------------------------------------------------------------------
  // Rendu
  // -------------------------------------------------------------------------

  return (
    <div
      className={cn(
        "flex flex-col border-l border-border bg-card",
        expanded ? "w-96" : "w-72"
      )}
    >
      {/* Header */}
      <div className="h-10 border-b border-border flex items-center px-3 gap-2 flex-shrink-0">
        <Languages className="w-3.5 h-3.5 text-primary" />
        <span className="text-[10px] font-semibold text-foreground uppercase tracking-wider flex-1">
          Transcription
        </span>
        {isConnected && (
          <>
            <span className="flex items-center gap-1">
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-success opacity-75" />
                <span className="relative inline-flex rounded-full h-2 w-2 bg-success" />
              </span>
              <span className="text-[8px] text-success font-medium">LIVE</span>
            </span>
            <span className="text-[7px] font-mono text-muted-foreground" title="Durée de session (auto-reconnect à 14 min)">
              {Math.floor(sessionElapsed / 60).toString().padStart(2, "0")}:{(sessionElapsed % 60).toString().padStart(2, "0")}
            </span>
          </>
        )}
        <div className="flex items-center gap-0.5">
          {onToggleExpand && (
            <button onClick={onToggleExpand}
              className="p-1 text-muted-foreground hover:text-foreground hover:bg-accent transition-colors">
              {expanded ? <Minimize2 className="w-3 h-3" /> : <Maximize2 className="w-3 h-3" />}
            </button>
          )}
          <button onClick={onClose}
            className="p-1 text-muted-foreground hover:text-foreground hover:bg-accent transition-colors">
            <X className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* Language picker + Start/Stop */}
      <div className="px-3 py-2 border-b border-border flex items-center gap-2">
        <div className="relative flex-1">
          <button onClick={() => setShowLangPicker(!showLangPicker)}
            className="w-full flex items-center gap-1.5 px-2 py-1 bg-muted border border-border text-[10px] hover:border-primary/30 transition-colors">
            <Globe className="w-3 h-3 text-muted-foreground" />
            <span>{currentLang.flag}</span>
            <span className="text-foreground flex-1 text-left">{currentLang.label}</span>
            <ChevronDown className="w-2.5 h-2.5 text-muted-foreground" />
          </button>
          {showLangPicker && (
            <div className="absolute z-30 top-full left-0 right-0 mt-0.5 bg-card border border-border shadow-lg">
              {LANGUAGES.map(lang => (
                <button key={lang.code}
                  onClick={() => {
                    setSelectedLang(lang.code);
                    setShowLangPicker(false);
                    if (isConnected) { handleStop(); setTimeout(handleStart, 500); }
                  }}
                  className={cn(
                    "w-full flex items-center gap-2 px-2 py-1.5 text-[10px] hover:bg-accent transition-colors",
                    selectedLang === lang.code ? "bg-accent text-primary" : "text-foreground"
                  )}>
                  <span>{lang.flag}</span>
                  <div className="flex-1 text-left">
                    <span className="font-medium">{lang.label}</span>
                    <span className="text-[8px] text-muted-foreground ml-1.5">{lang.description}</span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        <button
          onClick={isConnected ? handleStop : handleStart}
          disabled={connecting}
          className={cn(
            "flex items-center gap-1 px-2.5 py-1 text-[9px] font-semibold transition-colors",
            isConnected
              ? "bg-critical/10 text-critical hover:bg-critical/20"
              : connecting
              ? "bg-muted text-muted-foreground cursor-wait"
              : "bg-success/10 text-success hover:bg-success/20"
          )}>
          {isConnected ? (
            <><MicOff className="w-3 h-3" /> Arrêter</>
          ) : connecting ? (
            <><Mic className="w-3 h-3 animate-pulse" /> Connexion...</>
          ) : (
            <><Mic className="w-3 h-3" /> Démarrer</>
          )}
        </button>
      </div>

      {/* Toggle : inclure le micro opérateur */}
      <div className="px-3 py-1.5 border-b border-border flex items-center gap-2 bg-muted/30">
        <Headphones className="w-3 h-3 text-muted-foreground" />
        <span className="text-[9px] text-muted-foreground flex-1">
          Transcrire aussi le micro opérateur
        </span>
        <button
          onClick={() => setTranscribeOperator(v => !v)}
          className={cn(
            "relative w-7 h-3.5 rounded-full transition-colors",
            transcribeOperator ? "bg-primary" : "bg-muted-foreground/30"
          )}
          title={transcribeOperator ? "Désactiver" : "Activer"}
        >
          <span className={cn(
            "absolute top-0.5 w-2.5 h-2.5 bg-white rounded-full transition-transform",
            transcribeOperator ? "translate-x-3.5" : "translate-x-0.5"
          )} />
        </button>
      </div>

      {error && (
        <div className="px-3 py-1.5 bg-critical/10 text-critical text-[9px]">{error}</div>
      )}

      {/* Transcripts */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto p-3 space-y-2.5">
        {transcripts.length === 0 && !isConnected && (
          <div className="text-center py-8">
            <Languages className="w-8 h-8 text-muted-foreground/20 mx-auto mb-2" />
            <p className="text-[10px] text-muted-foreground">
              Cliquez "Démarrer" pour transcrire l'appel en temps réel
            </p>
            <p className="text-[9px] text-muted-foreground/60 mt-1">
              Appelant uniquement {transcribeOperator && "+ Opérateur"}
            </p>
            <p className="text-[8px] text-muted-foreground/40 mt-0.5">
              Français · Lingala · Swahili · Anglais
            </p>
          </div>
        )}

        {transcripts.length === 0 && isConnected && (
          <div className="text-center py-8">
            <Mic className="w-6 h-6 text-success/30 mx-auto mb-2 animate-pulse" />
            <p className="text-[10px] text-muted-foreground">Écoute en cours...</p>
            <p className="text-[8px] text-muted-foreground/60 mt-1">
              {transcribeOperator ? "Appelant + Opérateur" : "Appelant uniquement"}
            </p>
          </div>
        )}

        {transcripts.map(entry => {
          const info = getSpeakerInfo(entry.speaker, entry.speakerName);
          const Icon = info.icon;
          return (
            <div key={entry.id} className={cn("flex gap-2", entry.isFinal ? "" : "opacity-60")}>
              <div className={cn("w-5 h-5 flex items-center justify-center flex-shrink-0 mt-0.5", info.bg)}>
                <Icon className={cn("w-2.5 h-2.5", info.color)} />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5 mb-0.5">
                  <span className={cn("text-[8px] font-semibold uppercase tracking-wider", info.color)}>
                    {info.label}
                  </span>
                  <span className="text-[7px] text-muted-foreground font-mono">
                    {entry.timestamp.toLocaleTimeString("fr-FR", {
                      hour: "2-digit", minute: "2-digit", second: "2-digit",
                    })}
                  </span>
                  {!entry.isFinal && (
                    <span className="text-[7px] text-muted-foreground italic">en cours...</span>
                  )}
                </div>
                <p className={cn(
                  "text-[10px] leading-relaxed",
                  entry.isFinal ? "text-foreground" : "text-muted-foreground italic"
                )}>
                  {entry.text}
                </p>
              </div>
            </div>
          );
        })}
      </div>

      {/* Footer */}
      <div className="px-3 py-1.5 border-t border-border flex items-center gap-2">
        <span className="text-[8px] text-muted-foreground flex-1">
          {transcripts.filter(t => t.isFinal).length} segments
        </span>
        <button onClick={handleExport}
          disabled={transcripts.filter(t => t.isFinal).length === 0}
          className="flex items-center gap-1 text-[8px] text-muted-foreground hover:text-foreground disabled:opacity-30 transition-colors">
          <Download className="w-2.5 h-2.5" /> Exporter
        </button>
      </div>
    </div>
  );
}
