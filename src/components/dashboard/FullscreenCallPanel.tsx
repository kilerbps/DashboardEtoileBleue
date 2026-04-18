/**
 * FullscreenCallPanel — Vue plein écran d'un appel audio actif
 * Avec mute, hold, enregistrement, transfert et visualisation audio
 */

import { useState, useEffect, useRef } from "react";
import {
  PhoneOff, Mic, MicOff, Pause, Play, Circle, Square,
  PhoneForwarded, Minimize2, Volume2, User,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { type CallLine, type CallCategory } from "@/hooks/useMultiCall";

const categoryLabels: Record<CallCategory, string> = {
  sos: "Appel SOS",
  internal: "Appel Interne",
  field: "Appel Terrain",
  outbound: "Appel Sortant",
};

interface FullscreenCallPanelProps {
  line: CallLine;
  onClose: () => void;
  onHoldLine: (id: string) => void;
  onResumeLine: (id: string) => void;
  onEndLine: (id: string) => void;
  onToggleRecording: (id: string) => void;
  onToggleMute: (id: string) => void;
  onTransfer: () => void;
}

const fmt = (s: number) => {
  const m = Math.floor(s / 60);
  const h = Math.floor(m / 60);
  if (h > 0) return `${h}:${String(m % 60).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
  return `${m}:${String(s % 60).padStart(2, "0")}`;
};

export function FullscreenCallPanel({
  line, onClose, onHoldLine, onResumeLine, onEndLine, onToggleRecording, onToggleMute, onTransfer,
}: FullscreenCallPanelProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const animFrameRef = useRef<number>(0);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const [audioLevel, setAudioLevel] = useState(0);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let audioCtx: AudioContext | null = null;

    const startViz = async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        audioCtx = new AudioContext();
        const source = audioCtx.createMediaStreamSource(stream);
        const analyser = audioCtx.createAnalyser();
        analyser.fftSize = 256;
        analyser.smoothingTimeConstant = 0.8;
        source.connect(analyser);
        analyserRef.current = analyser;

        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;

        const bufferLength = analyser.frequencyBinCount;
        const dataArray = new Uint8Array(bufferLength);

        const draw = () => {
          animFrameRef.current = requestAnimationFrame(draw);
          analyser.getByteFrequencyData(dataArray);

          const w = canvas.width;
          const h = canvas.height;
          ctx.clearRect(0, 0, w, h);

          const avg = dataArray.reduce((a, b) => a + b, 0) / bufferLength;
          setAudioLevel(Math.round(avg));

          const barCount = 64;
          const barWidth = w / barCount - 1;
          const step = Math.floor(bufferLength / barCount);

          for (let i = 0; i < barCount; i++) {
            const value = dataArray[i * step] / 255;
            const barHeight = value * h * 0.8;
            const hue = line.status === "active" ? 142 : 45;
            const alpha = 0.3 + value * 0.7;
            ctx.fillStyle = `hsla(${hue}, 70%, 50%, ${alpha})`;
            const x = i * (barWidth + 1);
            const y = (h - barHeight) / 2;
            ctx.fillRect(x, y, barWidth, barHeight);
          }
        };

        draw();
      } catch (err) {
        console.warn("[FullscreenCall] Audio viz error:", err);
      }
    };

    if (line.status === "active") startViz();

    return () => {
      cancelAnimationFrame(animFrameRef.current);
      stream?.getTracks().forEach(t => t.stop());
      audioCtx?.close();
    };
  }, [line.status]);

  return (
    <div className="fixed inset-0 z-[80] bg-background flex flex-col items-center justify-center">
      <button onClick={onClose}
        className="absolute top-4 right-4 p-2 text-muted-foreground hover:text-foreground hover:bg-accent rounded-lg transition-colors z-10"
        title="Réduire">
        <Minimize2 className="w-5 h-5" />
      </button>

      {/* Status + category */}
      <div className="absolute top-4 left-4 flex items-center gap-3">
        <div className="flex items-center gap-2">
          <span className="relative flex h-3 w-3">
            {line.status === "active" && (
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-success opacity-75" />
            )}
            <span className={cn(
              "relative inline-flex rounded-full h-3 w-3",
              line.status === "active" ? "bg-success" : line.status === "on_hold" ? "bg-amber-400" : "bg-warning"
            )} />
          </span>
          <span className={cn(
            "text-xs font-semibold uppercase tracking-wider",
            line.status === "active" ? "text-success" : line.status === "on_hold" ? "text-amber-400" : "text-warning"
          )}>
            {line.status === "active" ? "En ligne" : line.status === "on_hold" ? "En attente" : "Connexion..."}
          </span>
        </div>
        <span className="text-[10px] text-muted-foreground font-medium">
          {categoryLabels[line.category] || "Appel"}
        </span>
        {line.isRecording && (
          <span className="flex items-center gap-1 text-xs text-critical font-medium animate-pulse">
            <Circle className="w-2.5 h-2.5 fill-critical" /> REC
          </span>
        )}
        {line.isMuted && (
          <span className="flex items-center gap-1 text-xs text-warning font-medium">
            <MicOff className="w-3 h-3" /> Muet
          </span>
        )}
      </div>

      {/* Avatar + name */}
      <div className="flex flex-col items-center gap-4 mb-8">
        <div className={cn(
          "w-28 h-28 rounded-full flex items-center justify-center transition-all duration-300",
          line.status === "active"
            ? "bg-success/10 ring-4 ring-success/20"
            : "bg-muted ring-4 ring-muted-foreground/10"
        )}
          style={{
            transform: line.status === "active" ? `scale(${1 + audioLevel / 500})` : "scale(1)",
          }}
        >
          <User className={cn(
            "w-14 h-14",
            line.status === "active" ? "text-success/50" : "text-muted-foreground/30"
          )} />
        </div>
        <div className="text-center">
          <div className="text-xl font-bold text-foreground">{line.call.citizenName}</div>
          {line.call.phone && (
            <div className="text-sm text-muted-foreground font-mono mt-1">{line.call.phone}</div>
          )}
        </div>
      </div>

      {/* Timer */}
      <div className="text-4xl font-mono text-foreground mb-8 tabular-nums">
        {fmt(line.elapsed)}
      </div>

      {/* Audio visualization */}
      <div className="w-full max-w-lg h-24 mb-10 px-8">
        <canvas ref={canvasRef} width={512} height={96} className="w-full h-full" />
        {line.status === "on_hold" && (
          <div className="text-center text-xs text-amber-400 mt-2 animate-pulse">
            Appel en attente...
          </div>
        )}
      </div>

      {/* Audio level indicator */}
      {line.status === "active" && (
        <div className="flex items-center gap-1 mb-6">
          <Volume2 className="w-3.5 h-3.5 text-muted-foreground" />
          <div className="flex items-end gap-0.5">
            {[1, 2, 3, 4, 5, 6, 7, 8].map(i => (
              <div key={i}
                className={cn("w-1 transition-all duration-100 rounded-full",
                  audioLevel >= i * 12 ? "bg-success" : "bg-muted-foreground/20"
                )}
                style={{ height: `${4 + i * 2}px` }}
              />
            ))}
          </div>
        </div>
      )}

      {/* Controls */}
      <div className="flex items-center gap-3">
        {/* Mute */}
        <button onClick={() => onToggleMute(line.id)}
          className={cn(
            "w-14 h-14 flex items-center justify-center rounded-full transition-colors",
            line.isMuted ? "bg-warning/10 text-warning ring-2 ring-warning/30" : "bg-accent text-foreground hover:bg-accent/80"
          )}
          title={line.isMuted ? "Réactiver micro" : "Couper micro"}>
          {line.isMuted ? <MicOff className="w-6 h-6" /> : <Mic className="w-6 h-6" />}
        </button>

        {/* Hold/Resume */}
        {line.status === "on_hold" ? (
          <button onClick={() => onResumeLine(line.id)}
            className="w-14 h-14 flex items-center justify-center bg-success/10 text-success hover:bg-success/20 rounded-full transition-colors"
            title="Reprendre">
            <Play className="w-6 h-6" />
          </button>
        ) : line.status === "active" ? (
          <button onClick={() => onHoldLine(line.id)}
            className="w-14 h-14 flex items-center justify-center bg-accent text-foreground hover:bg-accent/80 rounded-full transition-colors"
            title="En attente">
            <Pause className="w-6 h-6" />
          </button>
        ) : null}

        {/* Recording */}
        <button onClick={() => onToggleRecording(line.id)}
          className={cn(
            "w-14 h-14 flex items-center justify-center rounded-full transition-colors",
            line.isRecording ? "bg-critical/10 text-critical animate-pulse" : "bg-accent text-foreground hover:bg-accent/80"
          )}
          title={line.isRecording ? "Arrêter REC" : "Enregistrer"}>
          {line.isRecording ? <Square className="w-5 h-5 fill-critical" /> : <Circle className="w-5 h-5" />}
        </button>

        {/* Transfer — hidden for internal calls */}
        {line.category !== "internal" && (
          <button onClick={onTransfer}
            className="w-14 h-14 flex items-center justify-center bg-warning/10 text-warning hover:bg-warning/20 rounded-full transition-colors"
            title="Transférer">
            <PhoneForwarded className="w-5 h-5" />
          </button>
        )}

        {/* Hang up */}
        <button onClick={() => onEndLine(line.id)}
          className="w-16 h-16 flex items-center justify-center bg-critical text-white hover:bg-critical/80 rounded-full transition-colors shadow-lg"
          title="Raccrocher">
          <PhoneOff className="w-7 h-7" />
        </button>
      </div>
    </div>
  );
}
