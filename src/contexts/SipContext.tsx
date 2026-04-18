/**
 * SipContext — Gestion SIP WebRTC via sip.js pour les appels PABX/UCM
 *
 * Phase 1 — Stabilité : Reconnexion auto, keepalive, re-registration proactive
 * Phase 2 — Erreurs intelligentes : Classification, validation, test connexion
 * Phase 3 — Config centralisée DB : Config stockée en base (sip_config), admin-only write
 * Phase 4 — Unification flux PBX : call_history + incident auto pour appels PBX
 * Phase 5 — Appels sortants (IP to Mobile) via PBX/Yeastar gateway
 */

import {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useRef,
  type ReactNode,
} from "react";
import {
  UserAgent,
  Registerer,
  RegistererState,
  Invitation,
  Inviter,
  SessionState,
  type Session,
} from "sip.js";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";

// ── Types ─────────────────────────────────────────────────────────────────

export interface SipConfig {
  wssUrl: string;
  sipDomain: string;
  extension: string;
  password: string;
  enabled: boolean;
}

export type SipRegistrationState =
  | "unregistered"
  | "registering"
  | "registered"
  | "reconnecting"
  | "error";

export interface SipIncomingCall {
  id: string;
  callerNumber: string;
  callerDisplay: string;
  startedAt: string;
  session: Session;
  /** call_history row ID for PBX tracking */
  callHistoryId?: string;
  /** incident ID auto-created for PBX call */
  incidentId?: string;
}

/** Event logged for the SIP journal */
export interface SipLogEntry {
  timestamp: string;
  level: "info" | "warn" | "error";
  message: string;
}

/** Validation errors for SIP config fields */
export interface SipConfigValidation {
  wssUrl?: string;
  sipDomain?: string;
  extension?: string;
  password?: string;
}

/** Result of a connection test */
export interface SipTestResult {
  success: boolean;
  step: "wss" | "register" | "done";
  message: string;
}

/** Classify SIP response codes into user-friendly messages */
export function classifySipError(statusCode: number | string, rawMessage?: string): string {
  const code = typeof statusCode === "string" ? parseInt(statusCode, 10) : statusCode;
  switch (code) {
    case 401:
    case 403:
      return "Authentification refusée — mot de passe ou extension incorrect.";
    case 404:
      return "Extension SIP introuvable sur le PBX.";
    case 408:
      return "PBX injoignable — vérifiez l'adresse IP et le port.";
    case 480:
      return "Extension temporairement indisponible.";
    case 486:
      return "Ligne occupée.";
    case 503:
      return "PBX surchargé ou en maintenance.";
    case 504:
      return "Délai dépassé — le PBX ne répond pas.";
    default:
      if (rawMessage?.includes("certificate") || rawMessage?.includes("SSL") || rawMessage?.includes("TLS")) {
        return "Certificat SSL du PBX refusé. Acceptez-le d'abord dans votre navigateur.";
      }
      if (rawMessage?.includes("1006") || rawMessage?.includes("abnormal")) {
        return "Connexion WebSocket coupée anormalement. Vérifiez le réseau ou le certificat SSL.";
      }
      return rawMessage || `Erreur SIP (code ${code})`;
  }
}

/** Validate SIP config fields */
export function validateSipConfig(cfg: SipConfig): SipConfigValidation {
  const errors: SipConfigValidation = {};
  if (!cfg.wssUrl) {
    errors.wssUrl = "L'URL WSS est requise";
  } else if (!/^wss:\/\/.+/.test(cfg.wssUrl)) {
    errors.wssUrl = "L'URL doit commencer par wss://";
  } else if (!/^wss:\/\/[^/]+\/.+/.test(cfg.wssUrl)) {
    errors.wssUrl = "Format attendu : wss://domaine[:port]/ws";
  }
  if (!cfg.sipDomain) {
    errors.sipDomain = "Le domaine SIP est requis";
  } else if (!/^[\w.-]+$/.test(cfg.sipDomain)) {
    errors.sipDomain = "IP ou nom de domaine invalide";
  }
  if (!cfg.extension) {
    errors.extension = "L'extension est requise";
  } else if (!/^\d{3,6}$/.test(cfg.extension)) {
    errors.extension = "3 à 6 chiffres attendus";
  }
  if (!cfg.password) {
    errors.password = "Le mot de passe est requis";
  } else if (cfg.password.length < 4) {
    errors.password = "Minimum 4 caractères";
  }
  return errors;
}

interface SipContextValue {
  config: SipConfig;
  updateConfig: (cfg: Partial<SipConfig>) => void;
  registrationState: SipRegistrationState;
  reconnectAttempt: number;
  maxReconnectAttempts: number;
  lastError: string | null;
  sipLog: SipLogEntry[];
  incomingCall: SipIncomingCall | null;
  activeCall: SipIncomingCall | null;
  callDuration: number;
  answerCall: () => void;
  rejectCall: () => void;
  hangupCall: () => void;
  /** Initiate an outbound call via PBX (IP to Mobile) */
  makeCall: (phoneNumber: string, callerName?: string) => Promise<void>;
  testConnection: (cfg: SipConfig) => Promise<SipTestResult>;
  isConfigured: boolean;
  /** Whether the global config is loading from DB */
  configLoading: boolean;
}

const DEFAULT_CONFIG: SipConfig = {
  wssUrl: "wss://pbx.en-action.com/ws",
  sipDomain: "pbx.en-action.com",
  extension: "1001",
  password: "",
  enabled: false,
};

const LOCAL_CREDENTIALS_KEY = "sip-pbx-credentials"; // Per-operator: extension + password
const MAX_RECONNECT_ATTEMPTS = 5;
const RECONNECT_DELAYS = [1000, 2000, 4000, 8000, 16000, 30000];
// Keep-alive 15s — required to keep WebSocket open behind Nginx reverse proxy in production.
const KEEPALIVE_INTERVAL = 15;
const REGISTER_EXPIRES = 300;
const RE_REGISTER_SAFETY_MARGIN = 0.8;

// ── Local credential helpers (extension + password per operator) ──────────

function loadLocalCredentials(): { extension: string; password: string } {
  try {
    const raw = localStorage.getItem(LOCAL_CREDENTIALS_KEY);
    if (raw) return JSON.parse(raw);
  } catch {}
  return { extension: "", password: "" };
}

function saveLocalCredentials(ext: string, pwd: string) {
  try {
    localStorage.setItem(LOCAL_CREDENTIALS_KEY, JSON.stringify({ extension: ext, password: pwd }));
  } catch {}
}

/**
 * SDP modifier: strips browser-incompatible audio codecs
 */
function sanitizeSdp(description: RTCSessionDescriptionInit): Promise<RTCSessionDescriptionInit> {
  if (!description.sdp) return Promise.resolve(description);
  const lines = description.sdp.split("\r\n");
  const payloadTypesToRemove = new Set<string>(["2"]);
  for (const line of lines) {
    const rtpmapMatch = line.match(/^a=rtpmap:(\d+)\s+([^/\s]+)/i);
    if (!rtpmapMatch) continue;
    const [, pt, rawCodec] = rtpmapMatch;
    const codec = rawCodec.toUpperCase();
    if (
      pt === "2" || codec === "G726-32" || codec === "G726-24" || codec === "G726-16" ||
      codec === "G726-40" || codec === "AAL2-G726-16" || codec === "AAL2-G726-24" ||
      codec === "AAL2-G726-32" || codec === "AAL2-G726-40" || codec === "G721"
    ) {
      payloadTypesToRemove.add(pt);
    }
  }
  const removedPayloads = Array.from(payloadTypesToRemove);
  const cleanedLines = lines.filter((line) => {
    if (/^a=(rtpmap|fmtp|rtcp-fb):/i.test(line)) {
      return !removedPayloads.some((pt) =>
        line.startsWith(`a=rtpmap:${pt} `) || line.startsWith(`a=fmtp:${pt}`) || line.startsWith(`a=rtcp-fb:${pt}`)
      );
    }
    return true;
  }).map((line) => {
    if (!line.startsWith("m=audio ")) return line;
    const parts = line.split(" ");
    if (parts.length <= 3) return line;
    const header = parts.slice(0, 3);
    const payloads = parts.slice(3).filter((pt) => !payloadTypesToRemove.has(pt));
    return [...header, ...payloads].join(" ");
  });
  return Promise.resolve({ ...description, sdp: cleanedLines.join("\r\n") });
}

// ── Context ───────────────────────────────────────────────────────────────

const SipContext = createContext<SipContextValue>({
  config: DEFAULT_CONFIG,
  updateConfig: () => {},
  registrationState: "unregistered",
  reconnectAttempt: 0,
  maxReconnectAttempts: MAX_RECONNECT_ATTEMPTS,
  lastError: null,
  sipLog: [],
  incomingCall: null,
  activeCall: null,
  callDuration: 0,
  answerCall: () => {},
  rejectCall: () => {},
  hangupCall: () => {},
  makeCall: () => Promise.resolve(),
  testConnection: () => Promise.resolve({ success: false, step: "wss" as const, message: "" }),
  isConfigured: false,
  configLoading: true,
});

export function SipProvider({ children }: { children: ReactNode }) {
  const { operator } = useAuth();
  const [config, setConfig] = useState<SipConfig>(DEFAULT_CONFIG);
  const [configLoading, setConfigLoading] = useState(true);
  const [registrationState, setRegistrationState] = useState<SipRegistrationState>("unregistered");
  const [incomingCall, setIncomingCall] = useState<SipIncomingCall | null>(null);
  const [activeCall, setActiveCall] = useState<SipIncomingCall | null>(null);
  const [callDuration, setCallDuration] = useState(0);
  const [reconnectAttempt, setReconnectAttempt] = useState(0);
  const [lastError, setLastError] = useState<string | null>(null);
  const [sipLog, setSipLog] = useState<SipLogEntry[]>([]);

  const uaRef = useRef<UserAgent | null>(null);
  const registererRef = useRef<Registerer | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const durationTimerRef = useRef<number | null>(null);
  const incomingCallRef = useRef<SipIncomingCall | null>(null);
  const activeCallRef = useRef<SipIncomingCall | null>(null);
  const warmStreamRef = useRef<MediaStream | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const reconnectAttemptRef = useRef(0);
  const reRegisterTimerRef = useRef<number | null>(null);
  const cancelledRef = useRef(false);
  const operatorRef = useRef(operator);
  operatorRef.current = operator;

  const isConfigured = !!(config.wssUrl && config.sipDomain && config.extension && config.password);

  useEffect(() => { incomingCallRef.current = incomingCall; }, [incomingCall]);
  useEffect(() => { activeCallRef.current = activeCall; }, [activeCall]);

  // ── SIP Log helper ──────────────────────────────────────────────────────
  const addSipLog = useCallback((level: SipLogEntry["level"], message: string) => {
    const entry: SipLogEntry = { timestamp: new Date().toISOString(), level, message };
    console.log(`[SIP][${level.toUpperCase()}] ${message}`);
    setSipLog(prev => {
      const next = [entry, ...prev];
      return next.length > 50 ? next.slice(0, 50) : next;
    });
  }, []);

  // ── Phase 3: Load config from DB + local credentials ────────────────────
  useEffect(() => {
    let cancelled = false;
    async function loadFromDb() {
      try {
        const { data } = await supabase
          .from("sip_config")
          .select("wss_url, sip_domain, enabled")
          .limit(1)
          .single();

        if (cancelled) return;

        const localCreds = loadLocalCredentials();
        if (data) {
          setConfig({
            wssUrl: data.wss_url || DEFAULT_CONFIG.wssUrl,
            sipDomain: data.sip_domain || DEFAULT_CONFIG.sipDomain,
            extension: localCreds.extension || DEFAULT_CONFIG.extension,
            password: localCreds.password || DEFAULT_CONFIG.password,
            enabled: data.enabled ?? false,
          });
        } else {
          setConfig(prev => ({ ...prev, ...localCreds }));
        }
      } catch {
        // Fallback to local credentials only
        const localCreds = loadLocalCredentials();
        if (!cancelled) setConfig(prev => ({ ...prev, ...localCreds }));
      } finally {
        if (!cancelled) setConfigLoading(false);
      }
    }
    loadFromDb();
    return () => { cancelled = true; };
  }, []);

  // ── Update config: admin saves server config to DB, all save local creds ──
  const updateConfig = useCallback(async (partial: Partial<SipConfig>) => {
    setConfig(prev => {
      const next = { ...prev, ...partial };
      // Always save credentials locally (per operator browser)
      saveLocalCredentials(next.extension, next.password);
      return next;
    });
    setLastError(null);

    // If admin and server fields changed, persist to DB
    const isAdmin = operatorRef.current?.role === "admin";
    if (isAdmin && (partial.wssUrl !== undefined || partial.sipDomain !== undefined || partial.enabled !== undefined)) {
      const updates: Record<string, any> = { updated_at: new Date().toISOString() };
      if (partial.wssUrl !== undefined) updates.wss_url = partial.wssUrl;
      if (partial.sipDomain !== undefined) updates.sip_domain = partial.sipDomain;
      if (partial.enabled !== undefined) updates.enabled = partial.enabled;

      const { error } = await supabase
        .from("sip_config")
        .update(updates)
        .not("id", "is", null); // Update the singleton row
      if (error) {
        console.error("[SIP] Failed to save config to DB:", error.message);
      }
    }
  }, []);

  // Audio element
  useEffect(() => {
    if (!remoteAudioRef.current) {
      const audio = document.createElement("audio");
      audio.id = "sip-remote-audio";
      audio.autoplay = true;
      audio.style.display = "none";
      document.body.appendChild(audio);
      remoteAudioRef.current = audio;
    }
    return () => {
      if (remoteAudioRef.current) {
        document.body.removeChild(remoteAudioRef.current);
        remoteAudioRef.current = null;
      }
    };
  }, []);

  // Warm mic stream
  useEffect(() => {
    if (config.enabled && isConfigured) {
      navigator.mediaDevices?.getUserMedia({ audio: true }).then(stream => {
        warmStreamRef.current = stream;
        addSipLog("info", `Micro prêt (${stream.getAudioTracks().length} piste(s))`);
      }).catch((err) => {
        addSipLog("warn", `Micro inaccessible: ${err.message}`);
      });
    }
    return () => {
      if (warmStreamRef.current) {
        warmStreamRef.current.getTracks().forEach(t => t.stop());
        warmStreamRef.current = null;
      }
    };
  }, [config.enabled, isConfigured, addSipLog]);

  // ── Phase 4: PBX call_history integration ───────────────────────────────

  /** Create call_history for incoming PBX call (NO incident yet — created on answer to avoid duplicate SOS queue) */
  const createPbxCallRecord = useCallback(async (callerNumber: string, callerDisplay: string) => {
    const channelName = `pbx-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const opId = operatorRef.current?.id ?? null;

    try {
      const { data: callRow, error: callErr } = await supabase
        .from("call_history")
        .insert({
          channel_name: channelName,
          call_type: "pbx" as any,
          status: "ringing" as any,
          caller_name: callerDisplay || callerNumber,
          caller_phone: callerNumber,
          operator_id: opId,
          has_video: false,
        })
        .select("id")
        .single();

      if (callErr) {
        console.error("[SIP] call_history insert error:", callErr.message);
        return { callHistoryId: undefined, incidentId: undefined, channelName };
      }

      return {
        callHistoryId: callRow?.id,
        incidentId: undefined, // Incident created on answer only
        channelName,
      };
    } catch (err: any) {
      console.error("[SIP] createPbxCallRecord error:", err.message);
      return { callHistoryId: undefined, incidentId: undefined, channelName };
    }
  }, []);

  /** Update call_history when PBX call is answered + create incident now */
  const markPbxCallAnswered = useCallback(async (callHistoryId?: string, _incidentId?: string) => {
    if (!callHistoryId) return;
    const opId = operatorRef.current?.id ?? null;

    // Get call info for incident creation
    const { data: callData } = await supabase
      .from("call_history")
      .select("channel_name, caller_name, caller_phone")
      .eq("id", callHistoryId)
      .single();

    // Mark call as active
    await supabase
      .from("call_history")
      .update({
        status: "active" as any,
        answered_at: new Date().toISOString(),
        operator_id: opId,
      })
      .eq("id", callHistoryId);

    // Now create the incident (status in_progress to skip the call_queue trigger)
    if (callData) {
      const { data: incidentRow } = await supabase
        .from("incidents")
        .insert({
          reference: callData.channel_name,
          title: `Appel PBX — ${callData.caller_name || callData.caller_phone || "Inconnu"}`,
          type: "appel_pbx",
          caller_name: callData.caller_name,
          caller_phone: callData.caller_phone,
          status: "in_progress" as any,
          priority: "medium" as any,
          assigned_operator_id: opId,
        })
        .select("id")
        .single();

      // Link call to incident
      if (incidentRow?.id) {
        await supabase
          .from("call_history")
          .update({ incident_id: incidentRow.id })
          .eq("id", callHistoryId);

        // Update the active call ref with the incident ID
        if (activeCallRef.current && activeCallRef.current.callHistoryId === callHistoryId) {
          activeCallRef.current = { ...activeCallRef.current, incidentId: incidentRow.id };
          setActiveCall(prev => prev?.callHistoryId === callHistoryId ? { ...prev, incidentId: incidentRow.id } : prev);
        }
      }
    }
  }, []);

  /** Update call_history when PBX call ends */
  const markPbxCallEnded = useCallback(async (callHistoryId?: string, incidentId?: string, endedBy = "operator") => {
    if (!callHistoryId) return;
    await supabase
      .from("call_history")
      .update({
        status: "completed" as any,
        ended_at: new Date().toISOString(),
        ended_by: endedBy,
      })
      .eq("id", callHistoryId);

    if (incidentId) {
      await supabase
        .from("incidents")
        .update({
          status: "ended" as any,
          ended_by: endedBy,
          updated_at: new Date().toISOString(),
        })
        .eq("id", incidentId);
    }
  }, []);

  /** Update call_history when PBX call is rejected */
  const markPbxCallRejected = useCallback(async (callHistoryId?: string, incidentId?: string) => {
    if (!callHistoryId) return;
    await supabase
      .from("call_history")
      .update({
        status: "missed" as any,
        ended_at: new Date().toISOString(),
        ended_by: "operator_rejected",
      })
      .eq("id", callHistoryId);

    if (incidentId) {
      await supabase
        .from("incidents")
        .update({
          status: "ended" as any,
          ended_by: "operator_rejected",
          updated_at: new Date().toISOString(),
        })
        .eq("id", incidentId);
    }
  }, []);

  // ── Audio & session helpers ─────────────────────────────────────────────

  const attachRemoteAudio = useCallback((session: Session) => {
    const audioEl = remoteAudioRef.current;
    if (!audioEl) { addSipLog("warn", "Élément audio introuvable"); return; }

    const sdh = (session as any).sessionDescriptionHandler;
    const pc = sdh?.peerConnection as RTCPeerConnection | undefined;
    if (!pc) { addSipLog("warn", "PeerConnection introuvable"); return; }

    addSipLog("info", `PeerConnection: ${pc.connectionState} | ICE: ${pc.iceConnectionState}`);

    const attachExistingTracks = () => {
      const receivers = pc.getReceivers();
      const audioReceiver = receivers.find(r => r.track?.kind === "audio");
      if (audioReceiver?.track) {
        const stream = new MediaStream([audioReceiver.track]);
        audioEl.srcObject = stream;
        audioEl.play().catch(e => addSipLog("warn", `Lecture audio: ${e.message}`));
        return true;
      }
      return false;
    };

    if (!attachExistingTracks()) addSipLog("info", "Attente piste audio distante...");

    pc.ontrack = (event) => {
      if (event.track.kind === "audio") {
        addSipLog("info", "Piste audio distante reçue");
        const stream = new MediaStream([event.track]);
        audioEl.srcObject = stream;
        audioEl.play().catch(e => addSipLog("warn", `Lecture audio: ${e.message}`));
      }
    };

    pc.oniceconnectionstatechange = () => {
      addSipLog("info", `ICE: ${pc.iceConnectionState}`);
      if (pc.iceConnectionState === "connected" || pc.iceConnectionState === "completed") attachExistingTracks();
      if (pc.iceConnectionState === "failed") addSipLog("error", "ICE FAILED — l'appel risque de couper");
    };
  }, [addSipLog]);

  const startDurationTimer = useCallback(() => {
    setCallDuration(0);
    if (durationTimerRef.current) window.clearInterval(durationTimerRef.current);
    durationTimerRef.current = window.setInterval(() => setCallDuration(d => d + 1), 1000);
  }, []);

  const stopDurationTimer = useCallback(() => {
    if (durationTimerRef.current) { window.clearInterval(durationTimerRef.current); durationTimerRef.current = null; }
    setCallDuration(0);
  }, []);

  const watchSession = useCallback((session: Session, callInfo: SipIncomingCall) => {
    session.stateChange.addListener((state: SessionState) => {
      addSipLog("info", `Session → ${state}`);
      if (state === SessionState.Established) {
        addSipLog("info", "✅ Appel ÉTABLI");
        setIncomingCall(null);
        setActiveCall(callInfo);
        attachRemoteAudio(session);
        startDurationTimer();
        // Phase 4: mark answered
        markPbxCallAnswered(callInfo.callHistoryId, callInfo.incidentId);
      } else if (state === SessionState.Terminated) {
        addSipLog("info", "❌ Appel TERMINÉ");
        const wasActive = activeCallRef.current;
        setIncomingCall(null);
        setActiveCall(null);
        stopDurationTimer();
        if (remoteAudioRef.current) remoteAudioRef.current.srcObject = null;
        // Phase 4: mark ended if it was active (not rejected)
        if (wasActive?.callHistoryId) {
          markPbxCallEnded(wasActive.callHistoryId, wasActive.incidentId, "hangup");
        }
      }
    });
  }, [attachRemoteAudio, startDurationTimer, stopDurationTimer, addSipLog, markPbxCallAnswered, markPbxCallEnded]);

  // Answer incoming call
  const answerCall = useCallback(async () => {
    const call = incomingCallRef.current;
    if (!call) { addSipLog("warn", "answerCall: aucun appel entrant"); return; }

    const invitation = call.session as Invitation;
    addSipLog("info", `Décrochage appel de ${call.callerDisplay}`);

    try {
      let localStream = warmStreamRef.current;
      if (localStream) {
        const tracks = localStream.getAudioTracks();
        if (tracks.length === 0 || tracks[0].readyState === "ended") {
          addSipLog("warn", "Micro expiré, ré-acquisition...");
          localStream = null;
        }
      }
      if (!localStream) {
        localStream = await navigator.mediaDevices.getUserMedia({ audio: true });
        warmStreamRef.current = localStream;
      }

      await invitation.accept({
        sessionDescriptionHandlerOptions: { constraints: { audio: true, video: false } },
        sessionDescriptionHandlerModifiers: [sanitizeSdp],
      });
      addSipLog("info", "✅ Appel accepté");
    } catch (err: any) {
      addSipLog("error", `Échec décrochage: ${err.message || err}`);
      setIncomingCall(null);
    }
  }, [addSipLog]);

  // Reject incoming call
  const rejectCall = useCallback(() => {
    const call = incomingCallRef.current;
    if (!call) return;
    const invitation = call.session as Invitation;
    addSipLog("info", `Rejet appel de ${call.callerDisplay}`);
    invitation.reject().catch((err) => addSipLog("warn", `Erreur rejet: ${err.message}`));
    // Phase 4: mark rejected
    markPbxCallRejected(call.callHistoryId, call.incidentId);
    setIncomingCall(null);
  }, [addSipLog, markPbxCallRejected]);

  // Hangup active call
  const hangupCall = useCallback(() => {
    const call = activeCallRef.current;
    if (!call) return;
    const session = call.session;
    addSipLog("info", `Raccrocher, état: ${session.state}`);
    if (session.state === SessionState.Established) {
      session.bye().catch((err) => addSipLog("warn", `Erreur BYE: ${err.message}`));
    } else if (session.state === SessionState.Initial || session.state === SessionState.Establishing) {
      // For outbound calls, cancel the INVITE
      if (session instanceof Inviter) {
        session.cancel().catch(() => {});
      } else {
        (session as Invitation).reject?.().catch(() => {});
      }
    }
    // Phase 4: mark ended
    markPbxCallEnded(call.callHistoryId, call.incidentId, "operator_hangup");
    setActiveCall(null);
    stopDurationTimer();
  }, [stopDurationTimer, addSipLog, markPbxCallEnded]);

  // ── Phase 5: Outbound call (IP to Mobile) ──────────────────────────────
  const makeCall = useCallback(async (phoneNumber: string, callerName?: string) => {
    const ua = uaRef.current;
    if (!ua) {
      addSipLog("error", "UserAgent non initialisé");
      return;
    }
    if (registrationState !== "registered") {
      addSipLog("error", "Non enregistré sur le PBX — impossible d'appeler");
      return;
    }
    if (activeCallRef.current) {
      addSipLog("warn", "Un appel est déjà en cours");
      return;
    }

    // Normalize phone number: strip spaces/dashes, handle +243 → 0 prefix
    let normalized = phoneNumber.replace(/[\s\-().]/g, "");
    if (normalized.startsWith("+243")) {
      normalized = "0" + normalized.slice(4);
    } else if (normalized.startsWith("243") && normalized.length >= 12) {
      normalized = "0" + normalized.slice(3);
    }

    addSipLog("info", `📞 Appel sortant vers ${normalized}...`);

    // Ensure mic is ready
    let localStream = warmStreamRef.current;
    if (localStream) {
      const tracks = localStream.getAudioTracks();
      if (tracks.length === 0 || tracks[0].readyState === "ended") {
        localStream = null;
      }
    }
    if (!localStream) {
      try {
        localStream = await navigator.mediaDevices.getUserMedia({ audio: true });
        warmStreamRef.current = localStream;
      } catch (err: any) {
        addSipLog("error", `Micro inaccessible: ${err.message}`);
        return;
      }
    }

    const targetUri = UserAgent.makeURI(`sip:${normalized}@${config.sipDomain}`);
    if (!targetUri) {
      addSipLog("error", `URI invalide: sip:${normalized}@${config.sipDomain}`);
      return;
    }

    // Create call_history record for outbound call
    const channelName = `pbx-out-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const opId = operatorRef.current?.id ?? null;
    const displayName = callerName || normalized;

    let callHistoryId: string | undefined;
    try {
      const { data: callRow } = await supabase
        .from("call_history")
        .insert({
          channel_name: channelName,
          call_type: "pbx_outbound" as any,
          status: "ringing" as any,
          caller_name: displayName,
          caller_phone: normalized,
          operator_id: opId,
          has_video: false,
        })
        .select("id")
        .single();
      callHistoryId = callRow?.id;
    } catch (err: any) {
      addSipLog("warn", `call_history insert: ${err.message}`);
    }

    const inviter = new Inviter(ua, targetUri, {
      sessionDescriptionHandlerOptions: { constraints: { audio: true, video: false } },
      sessionDescriptionHandlerModifiers: [sanitizeSdp],
    });

    const callInfo: SipIncomingCall = {
      id: `sip-out-${Date.now()}`,
      callerNumber: normalized,
      callerDisplay: displayName,
      startedAt: new Date().toISOString(),
      session: inviter,
      callHistoryId,
      incidentId: undefined,
    };

    // Watch session lifecycle
    inviter.stateChange.addListener((state: SessionState) => {
      addSipLog("info", `Sortant → ${state}`);
      if (state === SessionState.Established) {
        addSipLog("info", "✅ Appel sortant ÉTABLI — interlocuteur a décroché");
        attachRemoteAudio(inviter);
        startDurationTimer();
        // Mark answered in DB
        if (callHistoryId) {
          supabase.from("call_history").update({
            status: "active" as any,
            answered_at: new Date().toISOString(),
          }).eq("id", callHistoryId).then(() => {});
        }
      } else if (state === SessionState.Terminated) {
        addSipLog("info", "❌ Appel sortant TERMINÉ");
        const wasActive = activeCallRef.current;
        setActiveCall(null);
        stopDurationTimer();
        if (remoteAudioRef.current) remoteAudioRef.current.srcObject = null;
        if (wasActive?.callHistoryId) {
          markPbxCallEnded(wasActive.callHistoryId, wasActive.incidentId, "hangup");
        }
      }
    });

    // Set active call immediately (shows ringing UI)
    setActiveCall(callInfo);

    try {
      await inviter.invite();
      addSipLog("info", "INVITE envoyé, sonnerie en cours...");
    } catch (err: any) {
      addSipLog("error", `Échec appel sortant: ${classifySipError(0, err.message)}`);
      setActiveCall(null);
      if (callHistoryId) {
        markPbxCallEnded(callHistoryId, undefined, "failed");
      }
    }
  }, [registrationState, config.sipDomain, addSipLog, attachRemoteAudio, startDurationTimer, stopDurationTimer, markPbxCallEnded]);

  // ── Test connection ─────────────────────────────────────────────────────
  const testConnection = useCallback(async (testCfg: SipConfig): Promise<SipTestResult> => {
    addSipLog("info", "🔍 Test de connexion démarré...");
    // Step 1: WebSocket
    try {
      const ws = new WebSocket(testCfg.wssUrl);
      const wsResult = await new Promise<boolean>((resolve) => {
        const timeout = setTimeout(() => { ws.close(); resolve(false); }, 5000);
        ws.onopen = () => { clearTimeout(timeout); ws.close(); resolve(true); };
        ws.onerror = () => { clearTimeout(timeout); resolve(false); };
      });
      if (!wsResult) {
        const msg = "WebSocket inaccessible — vérifiez l'URL et le certificat SSL.";
        addSipLog("error", msg);
        return { success: false, step: "wss", message: msg };
      }
      addSipLog("info", "✅ WebSocket accessible");
    } catch (err: any) {
      const msg = `WebSocket: ${err.message || err}`;
      addSipLog("error", msg);
      return { success: false, step: "wss", message: msg };
    }
    // Step 2: REGISTER
    try {
      const sipUri = UserAgent.makeURI(`sip:${testCfg.extension}@${testCfg.sipDomain}`);
      if (!sipUri) return { success: false, step: "register", message: "URI SIP invalide" };

      const testUa = new UserAgent({
        uri: sipUri,
        transportOptions: { server: testCfg.wssUrl, keepAliveInterval: 0 },
        authorizationUsername: testCfg.extension,
        authorizationPassword: testCfg.password,
        displayName: "Test",
        logLevel: "error",
      });
      const testReg = new Registerer(testUa, { expires: 60 });

      const registerResult = await new Promise<SipTestResult>((resolve) => {
        const timeout = setTimeout(() => {
          testReg.unregister().catch(() => {});
          testUa.stop().catch(() => {});
          resolve({ success: false, step: "register", message: "Délai d'enregistrement dépassé (5s)." });
        }, 5000);

        testReg.stateChange.addListener((state: RegistererState) => {
          if (state === RegistererState.Registered) {
            clearTimeout(timeout);
            testReg.unregister().catch(() => {});
            testUa.stop().catch(() => {});
            resolve({ success: true, step: "done", message: "Connexion et enregistrement SIP réussis !" });
          } else if (state === RegistererState.Terminated) {
            clearTimeout(timeout);
            testUa.stop().catch(() => {});
            resolve({ success: false, step: "register", message: "Enregistrement SIP refusé — vérifiez extension et mot de passe." });
          }
        });

        testUa.start().then(() => testReg.register()).catch((err: any) => {
          clearTimeout(timeout);
          testUa.stop().catch(() => {});
          resolve({ success: false, step: "register", message: classifySipError(0, err.message || String(err)) });
        });
      });

      addSipLog(registerResult.success ? "info" : "error", registerResult.message);
      return registerResult;
    } catch (err: any) {
      const msg = `Test REGISTER: ${err.message || err}`;
      addSipLog("error", msg);
      return { success: false, step: "register", message: msg };
    }
  }, [addSipLog]);

  // ── Cleanup helpers ─────────────────────────────────────────────────────
  const clearReconnectTimers = useCallback(() => {
    if (reconnectTimerRef.current) { window.clearTimeout(reconnectTimerRef.current); reconnectTimerRef.current = null; }
    if (reRegisterTimerRef.current) { window.clearTimeout(reRegisterTimerRef.current); reRegisterTimerRef.current = null; }
  }, []);

  // ── SIP UserAgent lifecycle ─────────────────────────────────────────────
  useEffect(() => {
    cancelledRef.current = false;

    if (!config.enabled || !isConfigured || configLoading) {
      clearReconnectTimers();
      if (registererRef.current) { registererRef.current.unregister().catch(() => {}); registererRef.current = null; }
      if (uaRef.current) { uaRef.current.stop().catch(() => {}); uaRef.current = null; }
      setRegistrationState("unregistered");
      setReconnectAttempt(0);
      reconnectAttemptRef.current = 0;
      return;
    }

    let ua: UserAgent | null = null;
    let registerer: Registerer | null = null;

    const scheduleReRegister = () => {
      if (reRegisterTimerRef.current) window.clearTimeout(reRegisterTimerRef.current);
      const delay = REGISTER_EXPIRES * RE_REGISTER_SAFETY_MARGIN * 1000;
      reRegisterTimerRef.current = window.setTimeout(() => {
        if (cancelledRef.current) return;
        const reg = registererRef.current;
        if (reg) {
          addSipLog("info", "Re-registration proactive");
          reg.register().then(() => { if (!cancelledRef.current) scheduleReRegister(); })
            .catch((err) => addSipLog("warn", `Re-registration échouée: ${err.message}`));
        }
      }, delay);
    };

    const attemptReconnect = () => {
      if (cancelledRef.current) return;
      const attempt = reconnectAttemptRef.current;
      if (attempt >= MAX_RECONNECT_ATTEMPTS) {
        addSipLog("error", `Échec reconnexion après ${MAX_RECONNECT_ATTEMPTS} tentatives`);
        setRegistrationState("error");
        setLastError("Connexion au PBX impossible après plusieurs tentatives.");
        return;
      }
      const delay = RECONNECT_DELAYS[Math.min(attempt, RECONNECT_DELAYS.length - 1)];
      addSipLog("warn", `Reconnexion ${attempt + 1}/${MAX_RECONNECT_ATTEMPTS} dans ${delay / 1000}s...`);
      setRegistrationState("reconnecting");
      setReconnectAttempt(attempt + 1);

      reconnectTimerRef.current = window.setTimeout(async () => {
        if (cancelledRef.current) return;
        reconnectAttemptRef.current = attempt + 1;
        try {
          const currentUa = uaRef.current;
          if (!currentUa) return;
          await currentUa.reconnect();
          addSipLog("info", "Transport reconnecté, re-registration...");
          const reg = registererRef.current;
          if (reg && !cancelledRef.current) {
            await reg.register();
            addSipLog("info", "✅ Re-registration réussie");
            reconnectAttemptRef.current = 0;
            setReconnectAttempt(0);
            setLastError(null);
            scheduleReRegister();
          }
        } catch (err: any) {
          addSipLog("error", `Reconnexion échouée: ${err.message || err}`);
          attemptReconnect();
        }
      }, delay);
    };

    const sipUri = UserAgent.makeURI(`sip:${config.extension}@${config.sipDomain}`);
    if (!sipUri) {
      setRegistrationState("error");
      setLastError("URI SIP invalide.");
      addSipLog("error", "URI SIP invalide");
      return;
    }

    try {
      ua = new UserAgent({
        uri: sipUri,
        transportOptions: { server: config.wssUrl, keepAliveInterval: KEEPALIVE_INTERVAL, keepAliveDebounce: 10 },
        authorizationUsername: config.extension,
        authorizationPassword: config.password,
        displayName: `Agent ${config.extension}`,
        logLevel: "warn",
        sessionDescriptionHandlerFactoryOptions: {
          peerConnectionConfiguration: {
            iceServers: [
              { urls: "stun:stun.l.google.com:19302" },
              { urls: "stun:stun1.l.google.com:19302" },
            ],
          },
        },
        delegate: {
          onInvite: async (invitation: Invitation) => {
            if (cancelledRef.current) return;
            const from = invitation.remoteIdentity;
            const callerNumber = from.uri.user || "Inconnu";
            let callerDisplay = from.displayName || callerNumber;

            // Lookup caller in users_directory by phone number
            if (callerNumber && callerNumber !== "Inconnu") {
              try {
                // Normalize: try exact match, then suffix match for local numbers
                const phoneSuffixes = [callerNumber];
                // If number has 9+ digits, also try last 9 digits (local format)
                const digits = callerNumber.replace(/\D/g, "");
                if (digits.length >= 9) {
                  phoneSuffixes.push(digits.slice(-9));
                }

                let foundName: string | null = null;
                for (const suffix of phoneSuffixes) {
                  if (foundName) break;
                  const { data } = await supabase
                    .from("users_directory")
                    .select("first_name, last_name, role, phone")
                    .or(`phone.ilike.%${suffix}`)
                    .limit(1)
                    .maybeSingle();
                  if (data) {
                    foundName = [data.first_name, data.last_name].filter(Boolean).join(" ");
                    if (data.role) foundName += ` (${data.role})`;
                  }
                }
                if (foundName) callerDisplay = foundName;
              } catch (err: any) {
                console.warn("[SIP] Caller lookup failed:", err.message);
              }
            }

            addSipLog("info", `📞 Appel PBX entrant de ${callerDisplay} (${callerNumber})`);

            // Phase 4: Create call_history + incident
            const { callHistoryId, incidentId } = await createPbxCallRecord(callerNumber, callerDisplay);

            const callInfo: SipIncomingCall = {
              id: `sip-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
              callerNumber,
              callerDisplay,
              startedAt: new Date().toISOString(),
              session: invitation,
              callHistoryId,
              incidentId,
            };

            watchSession(invitation, callInfo);
            setIncomingCall(callInfo);
          },
          onDisconnect: (error?: Error) => {
            if (cancelledRef.current) return;
            addSipLog("error", `Transport déconnecté${error ? `: ${error.message}` : ""}`);
            setRegistrationState("reconnecting");
            attemptReconnect();
          },
        },
      });

      registerer = new Registerer(ua, { expires: REGISTER_EXPIRES });

      registerer.stateChange.addListener((state: RegistererState) => {
        if (cancelledRef.current) return;
        addSipLog("info", `Registerer → ${state}`);
        switch (state) {
          case RegistererState.Registered:
            setRegistrationState("registered");
            setLastError(null);
            reconnectAttemptRef.current = 0;
            setReconnectAttempt(0);
            scheduleReRegister();
            break;
          case RegistererState.Unregistered:
          case RegistererState.Terminated:
            setRegistrationState(prev => prev === "reconnecting" ? "reconnecting" : "unregistered");
            break;
        }
      });

      ua.transport.onConnect = () => {
        if (!cancelledRef.current) addSipLog("info", "Transport WebSocket connecté");
      };

      ua.transport.onDisconnect = (error?: Error) => {
        if (cancelledRef.current) return;
        const msg = error ? error.message : "raison inconnue";
        addSipLog("error", `Transport WebSocket déconnecté: ${msg}`);
        setLastError(classifySipError(0, msg));
        if (reconnectAttemptRef.current === 0) attemptReconnect();
      };

      uaRef.current = ua;
      registererRef.current = registerer;
      setRegistrationState("registering");
      setLastError(null);
      addSipLog("info", `Connexion à ${config.wssUrl}...`);

      ua.start().then(() => {
        if (cancelledRef.current) return;
        addSipLog("info", "UserAgent démarré, enregistrement SIP...");
        return registerer!.register();
      }).catch((err: any) => {
        if (cancelledRef.current) return;
        const msg = err.message || String(err);
        addSipLog("error", `Connexion échouée: ${msg}`);
        setLastError(classifySipError(0, msg));
        setRegistrationState("error");
      });
    } catch (err: any) {
      addSipLog("error", `Initialisation SIP échouée: ${err.message || err}`);
      setRegistrationState("error");
      setLastError(`Erreur d'initialisation: ${err.message || err}`);
    }

    return () => {
      cancelledRef.current = true;
      clearReconnectTimers();
      if (registerer) registerer.unregister().catch(() => {});
      if (ua) ua.stop().catch(() => {});
      uaRef.current = null;
      registererRef.current = null;
      setRegistrationState("unregistered");
      setReconnectAttempt(0);
      reconnectAttemptRef.current = 0;
    };
  }, [config.enabled, config.wssUrl, config.sipDomain, config.extension, config.password, isConfigured, configLoading, watchSession, addSipLog, clearReconnectTimers, createPbxCallRecord]);

  return (
    <SipContext.Provider value={{
      config,
      updateConfig,
      registrationState,
      reconnectAttempt,
      maxReconnectAttempts: MAX_RECONNECT_ATTEMPTS,
      lastError,
      sipLog,
      incomingCall,
      activeCall,
      callDuration,
      answerCall,
      rejectCall,
      hangupCall,
      makeCall,
      testConnection,
      isConfigured,
      configLoading,
    }}>
      {children}
    </SipContext.Provider>
  );
}

export const useSip = () => useContext(SipContext);
