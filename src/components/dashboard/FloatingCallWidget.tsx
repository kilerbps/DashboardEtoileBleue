/**
 * FloatingCallWidget — Widget d'appel flottant en bas de l'écran
 * Affiche les lignes actives avec contrôles : mute, hold, record, raccrocher
 * Catégorise les appels : SOS, Interne, Terrain, Sortant
 */

import { useState } from "react";
import { PhoneOff, Pause, Play, Mic, MicOff, Circle, Square, ChevronUp, ChevronDown, Video, Users, PhoneForwarded, Languages, Maximize2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { type CallLine, type CallLineStatus, type CallCategory } from "@/hooks/useMultiCall";

interface FloatingCallWidgetProps {
  lines: CallLine[];
  activeLine: CallLine | null;
  onHoldLine: (lineId: string) => void;
  onResumeLine: (lineId: string) => void;
  onEndLine: (lineId: string) => void;
  onToggleRecording: (lineId: string) => void;
  onToggleMute: (lineId: string) => void;
  onToggleVideo?: () => void;
  onOpenOperators?: () => void;
  onTransfer?: () => void;
  onToggleTranscription?: () => void;
  isTranscribing?: boolean;
  onFullscreen?: () => void;
}

const statusConfig: Record<CallLineStatus, { label: string; color: string; bg: string; dot: string }> = {
  ringing: { label: "Sonnerie", color: "text-warning", bg: "bg-warning/10", dot: "bg-warning" },
  connecting: { label: "Connexion...", color: "text-warning", bg: "bg-warning/10", dot: "bg-warning" },
  active: { label: "En ligne", color: "text-success", bg: "bg-success/10", dot: "bg-success" },
  on_hold: { label: "En attente", color: "text-amber-400", bg: "bg-amber-400/10", dot: "bg-amber-400" },
  ended: { label: "Terminé", color: "text-muted-foreground", bg: "bg-muted", dot: "bg-muted-foreground" },
};

const categoryConfig: Record<CallCategory, { label: string; className: string }> = {
  sos: { label: "SOS", className: "bg-critical/10 text-critical border-critical/20" },
  internal: { label: "Interne", className: "bg-primary/10 text-primary border-primary/20" },
  field: { label: "Terrain", className: "bg-warning/10 text-warning border-warning/20" },
  outbound: { label: "Sortant", className: "bg-muted text-muted-foreground border-border" },
};

const fmt = (s: number) => {
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, "0")}`;
};

export function FloatingCallWidget({
  lines, activeLine, onHoldLine, onResumeLine, onEndLine, onToggleRecording, onToggleMute,
  onToggleVideo, onOpenOperators, onTransfer, onToggleTranscription, isTranscribing, onFullscreen,
}: FloatingCallWidgetProps) {
  const [expanded, setExpanded] = useState(true);

  if (lines.length === 0) return null;

  const config = activeLine ? statusConfig[activeLine.status] : statusConfig.connecting;

  if (!expanded) {
    return (
      <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50">
        <button
          onClick={() => setExpanded(true)}
          className={cn(
            "flex items-center gap-2 px-4 py-2 rounded-full shadow-lg border border-border backdrop-blur-md transition-all hover:scale-105",
            activeLine?.status === "active" ? "bg-success/90 text-white" : "bg-card/95 text-foreground"
          )}
        >
          <span className="relative flex h-2.5 w-2.5">
            {activeLine?.status === "active" && <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-white opacity-75" />}
            <span className={cn("relative inline-flex rounded-full h-2.5 w-2.5", activeLine?.status === "active" ? "bg-white" : config.dot)} />
          </span>
          <span className="text-xs font-semibold">{activeLine?.call.citizenName || "Appel"}</span>
          {activeLine && (
            <span className={cn("text-[8px] px-1.5 py-0.5 rounded-full border font-medium",
              categoryConfig[activeLine.category]?.className
            )}>
              {categoryConfig[activeLine.category]?.label}
            </span>
          )}
          <span className="text-xs font-mono opacity-80">{activeLine ? fmt(activeLine.elapsed) : "0:00"}</span>
          <span className="text-[9px] opacity-60">{lines.length} ligne{lines.length > 1 ? "s" : ""}</span>
          <ChevronUp className="w-3.5 h-3.5 opacity-60" />
        </button>
      </div>
    );
  }

  return (
    <div className="fixed bottom-0 left-0 right-0 z-50 pointer-events-none">
      <div className="max-w-2xl mx-auto pointer-events-auto">
        <div className="bg-card/95 backdrop-blur-xl border border-border border-b-0 rounded-t-xl shadow-2xl overflow-hidden">
          {/* Header */}
          <div
            className={cn("flex items-center justify-between px-4 py-2 cursor-pointer transition-colors", config.bg)}
            onClick={() => setExpanded(false)}
          >
            <div className="flex items-center gap-2">
              <span className="relative flex h-2.5 w-2.5">
                {activeLine?.status === "active" && <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-success opacity-75" />}
                <span className={cn("relative inline-flex rounded-full h-2.5 w-2.5", config.dot, activeLine?.status === "ringing" && "animate-pulse")} />
              </span>
              <span className={cn("text-xs font-semibold uppercase tracking-wider", config.color)}>
                {config.label}
              </span>
              <span className="text-[10px] text-muted-foreground">
                {lines.length}/3 ligne{lines.length > 1 ? "s" : ""}
              </span>
            </div>
            <ChevronDown className="w-4 h-4 text-muted-foreground" />
          </div>

          {/* Lines list */}
          {lines.map((line, idx) => {
            const lineConfig = statusConfig[line.status];
            const isActive = line.status === "active";
            const catConfig = categoryConfig[line.category];

            return (
              <div
                key={line.id}
                className={cn(
                  "flex items-center gap-3 px-4 py-2.5 transition-colors",
                  isActive ? "bg-success/5" : "bg-transparent",
                  idx > 0 && "border-t border-border/50"
                )}
              >
                {/* Line indicator */}
                <div className={cn(
                  "w-6 h-6 flex items-center justify-center rounded-full text-[10px] font-bold shrink-0",
                  isActive ? "bg-success text-white" : "bg-muted text-muted-foreground"
                )}>
                  {idx + 1}
                </div>

                {/* Caller info + category */}
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium text-foreground truncate">{line.call.citizenName}</span>
                    {line.call.phone && <span className="text-[10px] text-muted-foreground font-mono">{line.call.phone}</span>}
                    <span className={cn("text-[8px] px-1.5 py-0.5 rounded-full border font-medium shrink-0", catConfig?.className)}>
                      {catConfig?.label}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 mt-0.5">
                    <span className={cn("text-[10px] font-medium", lineConfig.color)}>{lineConfig.label}</span>
                    <span className={cn("text-[10px] font-mono", lineConfig.color)}>{fmt(line.elapsed)}</span>
                    {line.isRecording && (
                      <span className="flex items-center gap-0.5 text-[9px] text-critical font-medium">
                        <Circle className="w-1.5 h-1.5 fill-critical animate-pulse" /> REC
                      </span>
                    )}
                    {line.isMuted && (
                      <span className="flex items-center gap-0.5 text-[9px] text-warning font-medium">
                        <MicOff className="w-2.5 h-2.5" /> Muet
                      </span>
                    )}
                  </div>
                </div>

                {/* Line controls */}
                <div className="flex items-center gap-1 shrink-0">
                  {/* Mute */}
                  <button onClick={() => onToggleMute(line.id)}
                    className={cn("p-1.5 rounded-lg transition-colors",
                      line.isMuted ? "bg-warning/10 text-warning" : "text-muted-foreground hover:text-foreground hover:bg-accent"
                    )}
                    title={line.isMuted ? "Réactiver micro" : "Couper micro"}>
                    {line.isMuted ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                  </button>

                  {/* Hold/Resume */}
                  {line.status === "on_hold" ? (
                    <button onClick={() => onResumeLine(line.id)}
                      className="p-1.5 bg-success/10 text-success hover:bg-success/20 rounded-lg transition-colors"
                      title="Reprendre">
                      <Play className="w-3.5 h-3.5" />
                    </button>
                  ) : line.status === "active" ? (
                    <button onClick={() => onHoldLine(line.id)}
                      className="p-1.5 text-muted-foreground hover:text-foreground hover:bg-accent rounded-lg transition-colors"
                      title="Mettre en attente">
                      <Pause className="w-3.5 h-3.5" />
                    </button>
                  ) : null}

                  {/* Recording */}
                  <button onClick={() => onToggleRecording(line.id)}
                    className={cn("p-1.5 rounded-lg transition-colors",
                      line.isRecording ? "bg-critical/10 text-critical" : "text-muted-foreground hover:text-foreground hover:bg-accent"
                    )}
                    title={line.isRecording ? "Arrêter l'enregistrement" : "Enregistrer"}>
                    {line.isRecording ? <Square className="w-3.5 h-3.5 fill-critical" /> : <Circle className="w-3.5 h-3.5" />}
                  </button>

                  {/* Hang up */}
                  <button onClick={() => onEndLine(line.id)}
                    className="p-1.5 bg-critical/10 text-critical hover:bg-critical/20 rounded-lg transition-colors"
                    title="Raccrocher">
                    <PhoneOff className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}

          {/* Bottom actions */}
          <div className="flex items-center gap-1 px-4 py-2 border-t border-border/50 bg-muted/30">
            {onTransfer && lines.some(l => l.status === "active" && l.category !== "internal") && (
              <button onClick={onTransfer}
                className="flex items-center gap-1 text-[10px] text-warning hover:text-warning px-2.5 py-1.5 hover:bg-warning/10 rounded-lg transition-colors">
                <PhoneForwarded className="w-3.5 h-3.5" /> Transférer
              </button>
            )}
            {onToggleTranscription && (
              <button onClick={onToggleTranscription}
                className={cn("flex items-center gap-1 text-[10px] px-2.5 py-1.5 rounded-lg transition-colors",
                  isTranscribing ? "text-primary bg-primary/10" : "text-muted-foreground hover:text-foreground hover:bg-accent"
                )}>
                <Languages className="w-3.5 h-3.5" /> Transcription
              </button>
            )}
            {onOpenOperators && (
              <button onClick={onOpenOperators}
                className="flex items-center gap-1 text-[10px] text-muted-foreground hover:text-foreground px-2.5 py-1.5 hover:bg-accent rounded-lg transition-colors">
                <Users className="w-3.5 h-3.5" /> Équipe
              </button>
            )}
            {onToggleVideo && (
              <button onClick={onToggleVideo}
                className="flex items-center gap-1 text-[10px] text-muted-foreground hover:text-foreground px-2.5 py-1.5 hover:bg-accent rounded-lg transition-colors">
                <Video className="w-3.5 h-3.5" /> Vidéo
              </button>
            )}
            {onFullscreen && lines.some(l => l.status === "active") && (
              <button onClick={onFullscreen}
                className="flex items-center gap-1 text-[10px] text-muted-foreground hover:text-foreground px-2.5 py-1.5 hover:bg-accent rounded-lg transition-colors ml-auto">
                <Maximize2 className="w-3.5 h-3.5" /> Plein écran
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
