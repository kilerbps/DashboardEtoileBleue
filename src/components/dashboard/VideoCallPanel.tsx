/**
 * =============================================================================
 * VideoCallPanel — Interface d'appel vidéo plein écran
 * =============================================================================
 *
 * Affiche le flux vidéo distant en plein écran avec le flux local en PIP
 * (Picture-in-Picture). Tous les contrôles agissent directement sur les
 * pistes Agora via les callbacks du hook useMultiCall.
 *
 * FONCTIONNALITÉS :
 * - Flux vidéo distant (plein écran) + local (PIP coin bas-droit)
 * - Mute micro / Caméra on-off / Haut-parleur on-off
 * - Enregistrement (état visuel — Cloud Recording non encore connecté)
 * - Chat textuel intégré (messages locaux uniquement)
 * - Mode plein écran natif (Fullscreen API)
 * - Indicateur de niveau audio en temps réel
 *
 * @module VideoCallPanel
 * =============================================================================
 */

import { useState, useEffect, useRef, useCallback } from "react";
import {
  PhoneOff, Mic, MicOff, Video, VideoOff,
  Maximize2, Minimize2, Circle, Square,
  User, MessageSquare, Send, Volume2, VolumeX,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { type CallLine } from "@/hooks/useMultiCall";

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

interface VideoCallPanelProps {
  /** Ligne d'appel active avec les données Agora */
  line: CallLine;
  /** Callback pour raccrocher l'appel */
  onHangUp: () => void;
  /** Callback pour désactiver la vidéo et revenir à l'audio */
  onCloseVideo: () => void;
  /** Callback pour basculer le micro (mute/unmute) */
  onToggleMute: (lineId: string) => void;
  /** Callback pour basculer la caméra (on/off) */
  onToggleVideo: (lineId: string) => void;
  /** Affiche le flux vidéo local dans un élément DOM */
  playLocalVideo: (lineId: string, element: HTMLElement) => void;
  /** Affiche le flux vidéo distant dans un élément DOM */
  playRemoteVideo: (lineId: string, uid: number | string, element: HTMLElement) => void;
  /** Contrôle l'audio distant (haut-parleur on/off) */
  onSetRemoteAudio?: (lineId: string, enabled: boolean) => void;
}

// ---------------------------------------------------------------------------
// Composant
// ---------------------------------------------------------------------------

export function VideoCallPanel({
  line, onHangUp, onCloseVideo, onToggleMute, onToggleVideo,
  playLocalVideo, playRemoteVideo, onSetRemoteAudio,
}: VideoCallPanelProps) {
  // --- État local ---
  const [fullscreen, setFullscreen] = useState(false);
  const [recording, setRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [showChat, setShowChat] = useState(false);
  const [chatMessage, setChatMessage] = useState("");
  const [chatMessages, setChatMessages] = useState<{ from: string; text: string; time: Date }[]>([]);
  const [speakerOff, setSpeakerOff] = useState(false);
  const [recordingTime, setRecordingTime] = useState(0);

  // --- Refs DOM ---
  const panelRef = useRef<HTMLDivElement>(null);
  const remoteVideoRef = useRef<HTMLDivElement>(null);
  const localVideoRef = useRef<HTMLDivElement>(null);

  // --- Lecture vidéo locale ---
  useEffect(() => {
    if (line.isVideoOn && localVideoRef.current) {
      playLocalVideo(line.id, localVideoRef.current);
    }
  }, [line.isVideoOn, line.id, playLocalVideo]);

  // --- Lecture vidéo distante ---
  useEffect(() => {
    if (line.remoteUsers.length > 0 && remoteVideoRef.current) {
      const remoteUser = line.remoteUsers[0];
      if (remoteUser.videoTrack) {
        playRemoteVideo(line.id, remoteUser.uid, remoteVideoRef.current);
      }
    }
  }, [line.remoteUsers, line.id, playRemoteVideo]);

  // --- Timer de durée d'appel ---
  useEffect(() => {
    const t = setInterval(() => setElapsed(e => e + 1), 1000);
    return () => clearInterval(t);
  }, []);

  // --- Timer d'enregistrement ---
  useEffect(() => {
    if (!recording) { setRecordingTime(0); return; }
    const t = setInterval(() => setRecordingTime(r => r + 1), 1000);
    return () => clearInterval(t);
  }, [recording]);

  /**
   * Bascule le haut-parleur (audio distant).
   * Utilise `onSetRemoteAudio` pour contrôler la lecture des pistes distantes.
   */
  const handleToggleSpeaker = useCallback(() => {
    const newState = !speakerOff;
    setSpeakerOff(newState);
    if (onSetRemoteAudio) {
      onSetRemoteAudio(line.id, !newState);
    }
  }, [speakerOff, onSetRemoteAudio, line.id]);

  // --- Utilitaires ---

  /** Formate une durée en secondes → "H:MM:SS" ou "M:SS" */
  const fmt = (s: number) => {
    const m = Math.floor(s / 60);
    const h = Math.floor(m / 60);
    if (h > 0) return `${h}:${String(m % 60).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
    return `${m}:${String(s % 60).padStart(2, "0")}`;
  };

  /** Envoie un message dans le chat local */
  const handleSendChat = () => {
    if (!chatMessage.trim()) return;
    setChatMessages(prev => [...prev, {
      from: "Opérateur",
      text: chatMessage.trim(),
      time: new Date(),
    }]);
    setChatMessage("");
  };

  /** Bascule le mode plein écran natif du navigateur */
  const toggleFullscreen = () => {
    if (!fullscreen && panelRef.current) {
      panelRef.current.requestFullscreen?.();
    } else {
      document.exitFullscreen?.();
    }
    setFullscreen(!fullscreen);
  };

  const hasRemoteUsers = line.remoteUsers.length > 0;

  // --- Rendu ---

  return (
    <div
      ref={panelRef}
      className={cn(
        "bg-background flex flex-col",
        fullscreen
          ? "fixed inset-0 z-[90]"
          : "fixed inset-4 z-[90] border border-border shadow-2xl"
      )}
    >
      {/* ═══════════════════════ En-tête ═══════════════════════ */}
      <div className="h-10 bg-card border-b border-border flex items-center px-3 gap-3 flex-shrink-0">
        {/* Indicateur de connexion */}
        <div className="flex items-center gap-1.5">
          <span className="relative flex h-2 w-2">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-success opacity-75" />
            <span className="relative inline-flex rounded-full h-2 w-2 bg-success" />
          </span>
          <span className="text-[10px] font-semibold text-success uppercase tracking-wider">
            Appel Vidéo {line.status === "connecting" ? "(connexion...)" : ""}
          </span>
        </div>

        {/* Informations de l'appelant */}
        <div className="flex items-center gap-2 border-l border-border pl-3">
          <span className="text-[10px] font-medium text-foreground">{line.call.citizenName}</span>
          {line.call.phone && (
            <span className="text-[9px] text-muted-foreground font-mono">{line.call.phone}</span>
          )}
        </div>

        {/* Durée */}
        <span className="text-[10px] font-mono text-success">{fmt(elapsed)}</span>

        {/* Indicateur REC */}
        {recording && (
          <span className="flex items-center gap-1 text-[9px] text-critical font-medium animate-pulse">
            <Circle className="w-2 h-2 fill-critical" /> REC {fmt(recordingTime)}
          </span>
        )}

        {/* Nombre de participants */}
        {hasRemoteUsers && (
          <span className="text-[9px] text-primary font-medium">
            {line.remoteUsers.length} participant{line.remoteUsers.length > 1 ? "s" : ""}
          </span>
        )}

        {/* Boutons plein écran / fermer vidéo */}
        <div className="ml-auto flex items-center gap-1">
          <button onClick={toggleFullscreen}
            className="p-1.5 text-muted-foreground hover:text-foreground hover:bg-accent transition-colors"
            title={fullscreen ? "Quitter plein écran" : "Plein écran"}>
            {fullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>
          <button onClick={onCloseVideo}
            className="p-1.5 text-muted-foreground hover:text-foreground hover:bg-accent transition-colors"
            title="Revenir à l'audio">
            <VideoOff className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* ═══════════════════════ Zone vidéo ═══════════════════════ */}
      <div className="flex-1 flex min-h-0">
        {/* Flux vidéo distant */}
        <div className="flex-1 relative bg-muted/20 dark:bg-[#0a0a0a] flex items-center justify-center">
          <div ref={remoteVideoRef} className="absolute inset-0" />

          {/* Placeholder si aucun participant distant */}
          {!hasRemoteUsers && (
            <div className="text-center relative z-10">
              <div className="w-24 h-24 bg-accent/20 flex items-center justify-center mx-auto mb-4 rounded-full">
                <User className="w-12 h-12 text-muted-foreground/30" />
              </div>
              <div className="text-sm font-semibold text-foreground">{line.call.citizenName}</div>
              <div className="text-[10px] text-muted-foreground mt-1">
                {line.status === "connecting" ? "Connexion au canal..." : "En attente du correspondant..."}
              </div>
            </div>
          )}

          {/* PIP — Flux vidéo local (coin bas-droit) */}
          <div className={cn(
            "absolute bottom-4 right-4 w-40 h-28 border border-border overflow-hidden z-20 rounded",
            !line.isVideoOn && "bg-muted"
          )}>
            {line.isVideoOn ? (
              <div ref={localVideoRef} className="w-full h-full" />
            ) : (
              <div className="w-full h-full flex items-center justify-center bg-card">
                <div className="text-center">
                  <VideoOff className="w-5 h-5 text-muted-foreground mx-auto mb-1" />
                  <span className="text-[9px] text-muted-foreground">Caméra désactivée</span>
                </div>
              </div>
            )}
            <div className="absolute top-1 left-1 text-[8px] text-white bg-background/80 px-1 rounded">
              Vous
            </div>
          </div>
        </div>

        {/* ═══════════════════ Chat latéral ═══════════════════ */}
        {showChat && (
          <div className="w-64 border-l border-border flex flex-col bg-card">
            <div className="p-2.5 border-b border-border">
              <div className="text-[9px] uppercase tracking-wider text-muted-foreground font-semibold">
                Messages
              </div>
            </div>
            <div className="flex-1 overflow-y-auto p-2.5 space-y-2">
              {chatMessages.map((msg, i) => (
                <div key={i} className={cn("text-[10px]",
                  msg.from === "Opérateur" ? "text-right" : "text-left"
                )}>
                  <div className={cn("inline-block px-2 py-1 max-w-[85%] rounded",
                    msg.from === "Opérateur"
                      ? "bg-primary/10 text-primary"
                      : "bg-accent text-foreground"
                  )}>
                    {msg.text}
                  </div>
                  <div className="text-[8px] text-muted-foreground mt-0.5">
                    {msg.time.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}
                  </div>
                </div>
              ))}
              {chatMessages.length === 0 && (
                <div className="text-[9px] text-muted-foreground text-center py-4">
                  Aucun message
                </div>
              )}
            </div>
            <div className="p-2 border-t border-border flex gap-1.5">
              <input
                type="text"
                value={chatMessage}
                onChange={e => setChatMessage(e.target.value)}
                onKeyDown={e => e.key === "Enter" && handleSendChat()}
                placeholder="Message..."
                className="flex-1 px-2 py-1 bg-muted text-[10px] text-foreground border border-border rounded placeholder:text-muted-foreground/50 focus:outline-none focus:ring-1 focus:ring-primary"
              />
              <button onClick={handleSendChat}
                className="p-1.5 bg-primary text-primary-foreground rounded hover:bg-primary/90 transition-colors">
                <Send className="w-3 h-3" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* ═══════════════════════ Barre de contrôles ═══════════════════════ */}
      <div className="h-14 bg-card border-t border-border flex items-center justify-center gap-2 px-4 flex-shrink-0">
        {/* Mute micro */}
        <button onClick={() => onToggleMute(line.id)}
          className={cn("w-10 h-10 flex items-center justify-center rounded-lg transition-colors",
            line.isMuted
              ? "bg-warning/10 text-warning"
              : "bg-accent text-foreground hover:bg-accent/80"
          )}
          title={line.isMuted ? "Activer micro" : "Couper micro"}>
          {line.isMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
        </button>

        {/* Toggle caméra */}
        <button onClick={() => onToggleVideo(line.id)}
          className={cn("w-10 h-10 flex items-center justify-center rounded-lg transition-colors",
            !line.isVideoOn
              ? "bg-warning/10 text-warning"
              : "bg-accent text-foreground hover:bg-accent/80"
          )}
          title={!line.isVideoOn ? "Activer caméra" : "Couper caméra"}>
          {!line.isVideoOn ? <VideoOff className="w-4 h-4" /> : <Video className="w-4 h-4" />}
        </button>

        {/* Haut-parleur (audio distant) */}
        <button onClick={handleToggleSpeaker}
          className={cn("w-10 h-10 flex items-center justify-center rounded-lg transition-colors",
            speakerOff
              ? "bg-warning/10 text-warning"
              : "bg-accent text-foreground hover:bg-accent/80"
          )}
          title={speakerOff ? "Activer haut-parleur" : "Couper haut-parleur"}>
          {speakerOff ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
        </button>

        {/* Enregistrement */}
        <button onClick={() => setRecording(!recording)}
          className={cn("w-10 h-10 flex items-center justify-center rounded-lg transition-colors",
            recording
              ? "bg-critical/10 text-critical animate-pulse"
              : "bg-accent text-foreground hover:bg-accent/80"
          )}
          title={recording ? "Arrêter enregistrement" : "Enregistrer"}>
          {recording ? <Square className="w-4 h-4 fill-critical" /> : <Circle className="w-4 h-4" />}
        </button>

        {/* Chat */}
        <button onClick={() => setShowChat(!showChat)}
          className={cn("w-10 h-10 flex items-center justify-center rounded-lg transition-colors",
            showChat
              ? "bg-primary/10 text-primary"
              : "bg-accent text-foreground hover:bg-accent/80"
          )}
          title="Messages">
          <MessageSquare className="w-4 h-4" />
        </button>

        {/* Indicateur de niveau audio */}
        <div className="flex items-center gap-0.5 mx-2">
          {[1, 2, 3, 4, 5].map(i => (
            <div key={i}
              className={cn("w-0.5 transition-all duration-100 rounded-full",
                line.audioLevel >= i * 20 ? "bg-success" : "bg-muted-foreground/20"
              )}
              style={{ height: `${6 + i * 3}px` }}
            />
          ))}
        </div>

        <div className="w-px h-8 bg-border mx-2" />

        {/* Raccrocher */}
        <button onClick={onHangUp}
          className="h-10 px-6 bg-critical text-white rounded-lg flex items-center justify-center gap-2 font-semibold text-[11px] hover:bg-critical/80 transition-colors">
          <PhoneOff className="w-4 h-4" /> Raccrocher
        </button>
      </div>
    </div>
  );
}
