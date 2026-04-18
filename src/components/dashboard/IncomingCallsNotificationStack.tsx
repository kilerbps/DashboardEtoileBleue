/**
 * IncomingCallsNotificationStack — Terminal flottant, draggable & réductible
 * pour les notifications d'appels entrants.
 *
 * Fusionne 3 sources :
 * - callQueue (SOS citoyens)
 * - internalCalls (broadcast secouristes/hôpitaux)
 * - operatorCall (appel direct opérateur-à-opérateur)
 */

import { useState, useEffect, useMemo, useCallback, useRef } from "react";
import {
  Phone, PhoneOff, Video, User, AlertTriangle,
  Ambulance, Building2, Headphones, Clock,
  GripVertical, Minimize2, Maximize2, Radio,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { InternalIncomingCall, CallerRole } from "@/hooks/useInternalIncomingCalls";
import type { IncomingOperatorCall } from "@/hooks/useOperatorCalls";
import type { QueueEntry } from "@/hooks/useCallQueue";
import type { SipIncomingCall } from "@/contexts/SipContext";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Tooltip, TooltipContent, TooltipTrigger, TooltipProvider } from "@/components/ui/tooltip";

import type { TakenCallInfo } from "@/components/dashboard/GlobalIncomingCallsTerminal";

// ─── Unified call item ─────────────────────────────────────────────────────

type CallSource = "sos" | "internal" | "operator" | "sip";

interface UnifiedCallItem {
  id: string;
  source: CallSource;
  callerRole: CallerRole;
  callerName: string;
  channelName: string;
  callType: "audio" | "video";
  startedAt: string;
  priority?: string;
  callerLat?: number | null;
  callerLng?: number | null;
  hasVideo?: boolean;
  takenBy?: string; // operator name who took this call
  raw: any;
}

// ─── Role styling config ────────────────────────────────────────────────────

const ROLE_CONFIG: Record<string, {
  label: string;
  icon: typeof User;
  borderClass: string;
  bgClass: string;
  textClass: string;
  badgeClass: string;
}> = {
  citoyen: {
    label: "SOS Citoyen",
    icon: AlertTriangle,
    borderClass: "border-l-destructive",
    bgClass: "bg-destructive/5",
    textClass: "text-destructive",
    badgeClass: "bg-destructive/10 text-destructive border-destructive/20",
  },
  secouriste: {
    label: "Urgentiste",
    icon: Ambulance,
    borderClass: "border-l-warning",
    bgClass: "bg-warning/5",
    textClass: "text-warning",
    badgeClass: "bg-warning/10 text-warning border-warning/20",
  },
  volontaire: {
    label: "Volontaire",
    icon: Ambulance,
    borderClass: "border-l-warning",
    bgClass: "bg-warning/5",
    textClass: "text-warning",
    badgeClass: "bg-warning/10 text-warning border-warning/20",
  },
  hopital: {
    label: "Hôpital",
    icon: Building2,
    borderClass: "border-l-primary",
    bgClass: "bg-primary/5",
    textClass: "text-primary",
    badgeClass: "bg-primary/10 text-primary border-primary/20",
  },
  call_center: {
    label: "Opérateur",
    icon: Headphones,
    borderClass: "border-l-[hsl(var(--accent))]",
    bgClass: "bg-accent/30",
    textClass: "text-accent-foreground",
    badgeClass: "bg-accent/30 text-accent-foreground border-accent/30",
  },
  admin: {
    label: "Admin",
    icon: Headphones,
    borderClass: "border-l-[hsl(var(--accent))]",
    bgClass: "bg-accent/30",
    textClass: "text-accent-foreground",
    badgeClass: "bg-accent/30 text-accent-foreground border-accent/30",
  },
  superviseur: {
    label: "Superviseur",
    icon: Headphones,
    borderClass: "border-l-[hsl(var(--accent))]",
    bgClass: "bg-accent/30",
    textClass: "text-accent-foreground",
    badgeClass: "bg-accent/30 text-accent-foreground border-accent/30",
  },
  unknown: {
    label: "Appel entrant",
    icon: Phone,
    borderClass: "border-l-muted-foreground",
    bgClass: "bg-muted/50",
    textClass: "text-muted-foreground",
    badgeClass: "bg-muted text-muted-foreground border-muted",
  },
  pbx: {
    label: "Appel PBX",
    icon: Radio,
    borderClass: "border-l-primary",
    bgClass: "bg-primary/5",
    textClass: "text-primary",
    badgeClass: "bg-primary/10 text-primary border-primary/20",
  },
};

function getRoleConfig(role: string) {
  return ROLE_CONFIG[role] || ROLE_CONFIG.unknown;
}

// ─── Elapsed timer ──────────────────────────────────────────────────────────

function ElapsedTimer({ startedAt }: { startedAt: string }) {
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    const start = new Date(startedAt).getTime();
    const update = () => setElapsed(Math.floor((Date.now() - start) / 1000));
    update();
    const interval = setInterval(update, 1000);
    return () => clearInterval(interval);
  }, [startedAt]);

  const mins = Math.floor(elapsed / 60);
  const secs = elapsed % 60;
  return (
    <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
      {mins}:{secs.toString().padStart(2, "0")}
    </span>
  );
}

// ─── Timeout progress bar (45s) ─────────────────────────────────────────────

const TIMEOUT_MS = 45_000;

function TimeoutBar({ startedAt }: { startedAt: string }) {
  const [remaining, setRemaining] = useState(100);

  useEffect(() => {
    const start = new Date(startedAt).getTime();
    const update = () => {
      const elapsed = Date.now() - start;
      const pct = Math.max(0, Math.min(100, ((TIMEOUT_MS - elapsed) / TIMEOUT_MS) * 100));
      setRemaining(pct);
    };
    update();
    const interval = setInterval(update, 500);
    return () => clearInterval(interval);
  }, [startedAt]);

  return (
    <Progress
      value={remaining}
      className={cn(
        "h-1 w-full mt-1",
        remaining < 25 ? "[&>div]:bg-destructive" : remaining < 50 ? "[&>div]:bg-warning" : "[&>div]:bg-primary",
      )}
    />
  );
}

// ─── Single call card ───────────────────────────────────────────────────────

interface CallCardProps {
  call: UnifiedCallItem;
  onAnswer: (call: UnifiedCallItem) => void;
  onReject: (call: UnifiedCallItem) => void;
}

function CallCard({ call, onAnswer, onReject }: CallCardProps) {
  const config = getRoleConfig(call.callerRole);
  const Icon = config.icon;
  const [pulse, setPulse] = useState(true);
  const isTaken = !!call.takenBy;

  useEffect(() => {
    if (isTaken) return;
    const t = setInterval(() => setPulse(p => !p), 800);
    return () => clearInterval(t);
  }, [isTaken]);

  // "Taken by X" card — greyed out, no action buttons
  if (isTaken) {
    return (
      <div
        className={cn(
          "flex flex-col p-2.5 rounded-lg border border-l-[3px] transition-all duration-300 opacity-60",
          "animate-in slide-in-from-right-5 fade-in-0",
          "border-l-muted-foreground bg-muted/30",
        )}
      >
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-full flex items-center justify-center shrink-0 bg-muted">
            <Phone className="w-4 h-4 text-muted-foreground" />
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-1.5">
              <Badge variant="outline" className="text-[9px] px-1.5 py-0 h-4 border bg-muted text-muted-foreground border-muted">
                ✓ Pris en charge
              </Badge>
            </div>
            <div className="flex items-center gap-1.5 mt-0.5">
              <span className="text-xs text-muted-foreground truncate">
                {call.callerName} → {call.takenBy}
              </span>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className={cn(
        "flex flex-col p-2.5 rounded-lg border border-l-[3px] transition-all duration-300",
        "animate-in slide-in-from-right-5 fade-in-0",
        config.borderClass,
        config.bgClass,
      )}
    >
      <div className="flex items-center gap-2.5">
        <div className={cn(
          "w-8 h-8 rounded-full flex items-center justify-center shrink-0 transition-transform",
          config.bgClass,
          pulse && "scale-110",
        )}>
          <Icon className={cn("w-4 h-4", config.textClass)} />
        </div>

        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1.5">
            <Badge variant="outline" className={cn("text-[9px] px-1.5 py-0 h-4 border", config.badgeClass)}>
              {config.label}
            </Badge>
            {call.priority && call.priority !== "medium" && (
              <Badge variant="outline" className={cn(
                "text-[9px] px-1.5 py-0 h-4",
                call.priority === "critical" && "bg-destructive/10 text-destructive border-destructive/20",
                call.priority === "high" && "bg-warning/10 text-warning border-warning/20",
                call.priority === "low" && "bg-muted/10 text-muted-foreground border-muted-foreground/20",
              )}>
                {call.priority === "critical" ? "Critique" : call.priority === "high" ? "Urgent" : call.priority === "low" ? "Faible" : call.priority}
              </Badge>
            )}
            {call.hasVideo && (
              <Badge variant="outline" className="text-[9px] px-1.5 py-0 h-4 bg-primary/10 text-primary border-primary/20">
                <Video className="w-2.5 h-2.5 mr-0.5" />
                Vidéo
              </Badge>
            )}
          </div>
          <div className="flex items-center gap-1.5 mt-0.5">
            <span className="text-xs font-medium text-foreground truncate">
              {call.callerName}
            </span>
            <div className="flex items-center gap-0.5">
              <Clock className="w-2.5 h-2.5 text-muted-foreground" />
              <ElapsedTimer startedAt={call.startedAt} />
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            onClick={() => onReject(call)}
            className="w-7 h-7 rounded-full bg-destructive/10 text-destructive flex items-center justify-center hover:bg-destructive/20 transition-colors"
            title="Refuser"
          >
            <PhoneOff className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => onAnswer(call)}
            className="w-7 h-7 rounded-full bg-success text-success-foreground flex items-center justify-center hover:bg-success/90 transition-colors animate-pulse"
            title="Décrocher"
          >
            {call.hasVideo || call.callType === "video" ? <Video className="w-3.5 h-3.5" /> : <Phone className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {call.source === "internal" && (
        <TimeoutBar startedAt={call.startedAt} />
      )}
    </div>
  );
}

// ─── Realtime status dot ────────────────────────────────────────────────────

function RealtimeDot({ connected }: { connected: boolean }) {
  return (
    <TooltipProvider delayDuration={200}>
      <Tooltip>
        <TooltipTrigger asChild>
          <span
            className={cn(
              "inline-block w-2 h-2 rounded-full shrink-0 transition-colors",
              connected ? "bg-success" : "bg-destructive animate-pulse",
            )}
          />
        </TooltipTrigger>
        <TooltipContent side="bottom" className="text-xs">
          {connected ? "Realtime connecté" : "Realtime déconnecté"}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

// ─── Drag & position helpers ────────────────────────────────────────────────

const STORAGE_KEY = "incoming-calls-terminal-state";
const MARGIN = 16;

interface TerminalState {
  x: number;
  y: number;
  collapsed: boolean;
}

function loadState(): TerminalState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw);
  } catch {}
  return { x: window.innerWidth - 360, y: 8, collapsed: false };
}

function saveState(state: TerminalState) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {}
}

function clampPosition(x: number, y: number, w: number, h: number) {
  const maxX = window.innerWidth - w - MARGIN;
  const maxY = window.innerHeight - h - MARGIN;
  return {
    x: Math.max(MARGIN, Math.min(x, maxX)),
    y: Math.max(MARGIN, Math.min(y, maxY)),
  };
}

// ─── Main stack component ───────────────────────────────────────────────────

interface IncomingCallsNotificationStackProps {
  queueCalls: QueueEntry[];
  internalCalls: InternalIncomingCall[];
  operatorCall: IncomingOperatorCall | null;
  sipCall?: SipIncomingCall | null;
  onAnswerSOS: (entry: QueueEntry) => void;
  onRejectSOS?: (entry: QueueEntry) => void;
  onAnswerInternal: (callId: string, channelName: string, hasVideo: boolean) => void;
  onRejectInternal: (callId: string) => void;
  onAnswerOperator: (callId: string, channelName: string, type: "audio" | "video") => void;
  onRejectOperator: (callId: string) => void;
  onAnswerSip?: () => void;
  onRejectSip?: () => void;
  operatorId?: string | null;
  takenCalls?: TakenCallInfo[];
  videoChannels?: Set<string>;
  realtimeConnected?: boolean;
}

export function IncomingCallsNotificationStack({
  queueCalls,
  internalCalls,
  operatorCall,
  sipCall,
  onAnswerSOS,
  onRejectSOS,
  onAnswerInternal,
  onRejectInternal,
  onAnswerOperator,
  onRejectOperator,
  onAnswerSip,
  onRejectSip,
  operatorId,
  takenCalls = [],
  videoChannels,
  realtimeConnected = false,
}: IncomingCallsNotificationStackProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ x: number; y: number }>(() => {
    const s = loadState();
    return { x: s.x, y: s.y };
  });
  const [collapsed, setCollapsed] = useState(() => loadState().collapsed);
  const dragRef = useRef<{ startX: number; startY: number; originX: number; originY: number } | null>(null);
  const hasMovedRef = useRef(false);

  // Persist state
  useEffect(() => {
    saveState({ x: pos.x, y: pos.y, collapsed });
  }, [pos, collapsed]);

  // Clamp on resize
  useEffect(() => {
    const onResize = () => {
      setPos(prev => {
        const el = containerRef.current;
        const w = el?.offsetWidth ?? 340;
        const h = el?.offsetHeight ?? 48;
        return clampPosition(prev.x, prev.y, w, h);
      });
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  // Unified drag logic
  const startDrag = useCallback((clientX: number, clientY: number) => {
    dragRef.current = { startX: clientX, startY: clientY, originX: pos.x, originY: pos.y };
    hasMovedRef.current = false;
  }, [pos]);

  const handlePointerMove = useCallback((clientX: number, clientY: number) => {
    if (!dragRef.current) return;
    const dx = clientX - dragRef.current.startX;
    const dy = clientY - dragRef.current.startY;
    if (Math.abs(dx) > 5 || Math.abs(dy) > 5) hasMovedRef.current = true;
    const el = containerRef.current;
    const w = el?.offsetWidth ?? 340;
    const h = el?.offsetHeight ?? 48;
    setPos(clampPosition(dragRef.current.originX + dx, dragRef.current.originY + dy, w, h));
  }, []);

  const handlePointerEnd = useCallback(() => {
    dragRef.current = null;
  }, []);

  // Mouse handlers
  const onMouseDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    startDrag(e.clientX, e.clientY);
    const onMove = (ev: MouseEvent) => handlePointerMove(ev.clientX, ev.clientY);
    const onUp = () => { handlePointerEnd(); window.removeEventListener("mousemove", onMove); window.removeEventListener("mouseup", onUp); };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  }, [startDrag, handlePointerMove, handlePointerEnd]);

  // Touch handlers
  const onTouchStart = useCallback((e: React.TouchEvent) => {
    const t = e.touches[0];
    startDrag(t.clientX, t.clientY);
    const onMove = (ev: TouchEvent) => { ev.preventDefault(); handlePointerMove(ev.touches[0].clientX, ev.touches[0].clientY); };
    const onEnd = () => { handlePointerEnd(); window.removeEventListener("touchmove", onMove); window.removeEventListener("touchend", onEnd); };
    window.addEventListener("touchmove", onMove, { passive: false });
    window.addEventListener("touchend", onEnd);
  }, [startDrag, handlePointerMove, handlePointerEnd]);

  // Tap vs drag for collapsed badge
  const handleBadgeClick = useCallback(() => {
    if (!hasMovedRef.current) setCollapsed(false);
  }, []);

  // Unified calls
  const unifiedCalls = useMemo<UnifiedCallItem[]>(() => {
    const items: UnifiedCallItem[] = [];

    if (sipCall) {
      items.push({
        id: `sip-${sipCall.id}`,
        source: "sip",
        callerRole: "pbx" as CallerRole,
        callerName: sipCall.callerDisplay || sipCall.callerNumber || "Appel PBX",
        channelName: `sip-${sipCall.id}`,
        callType: "audio",
        startedAt: sipCall.startedAt,
        raw: sipCall,
      });
    }

    if (operatorCall) {
      items.push({
        id: `op-${operatorCall.id}`,
        source: "operator",
        callerRole: "call_center",
        callerName: operatorCall.caller_name || "Opérateur",
        channelName: operatorCall.channel_name,
        callType: operatorCall.call_type as "audio" | "video",
        startedAt: operatorCall.started_at,
        raw: operatorCall,
      });
    }

    for (const call of internalCalls) {
      items.push({
        id: `int-${call.id}`,
        source: "internal",
        callerRole: call.caller_role,
        callerName: call.caller_name || "Agent terrain",
        channelName: call.channel_name,
        callType: call.has_video ? "video" : "audio",
        startedAt: call.started_at,
        callerLat: call.caller_lat,
        callerLng: call.caller_lng,
        raw: call,
      });
    }

    for (const entry of queueCalls) {
      // Never show "answered" entries as actionable notification cards
      if (entry.status === "answered") continue;
      items.push({
        id: `sos-${entry.id}`,
        source: "sos",
        callerRole: "citoyen",
        callerName: entry.caller_name || "Citoyen",
        channelName: entry.channel_name,
        callType: videoChannels?.has(entry.channel_name) ? "video" : "audio",
        startedAt: entry.created_at,
        priority: entry.priority,
        callerLat: entry.caller_lat,
        callerLng: entry.caller_lng,
        hasVideo: videoChannels?.has(entry.channel_name) ?? false,
        raw: entry,
      });
    }

    // Add "taken by other" entries for brief display
    const takenMap = new Map(takenCalls.map((t) => [t.channelName, t]));
    for (const [channelName, taken] of takenMap) {
      // Don't add if already in items
      if (items.some((i) => i.channelName === channelName)) continue;
      items.push({
        id: `taken-${channelName}`,
        source: "sos",
        callerRole: "citoyen",
        callerName: channelName,
        channelName,
        callType: "audio",
        startedAt: new Date(taken.takenAt).toISOString(),
        takenBy: taken.operatorName,
        raw: null,
      });
    }

    return items;
  }, [sipCall, operatorCall, internalCalls, queueCalls, operatorId, takenCalls, videoChannels]);

  // Separate active calls from "taken" entries
  const activeCalls = useMemo(() => unifiedCalls.filter(c => !c.takenBy), [unifiedCalls]);
  const takenEntries = useMemo(() => unifiedCalls.filter(c => !!c.takenBy), [unifiedCalls]);
  const hasActiveCalls = activeCalls.length > 0;

  useEffect(() => {
    if (hasActiveCalls) {
      setCollapsed(false);
    }
  }, [hasActiveCalls]);

  // ─── Standby mode (no active calls) ────────────────────────────────────
  if (!hasActiveCalls) {
    // Show taken entries floating above standby if any
    const takenOverlay = takenEntries.length > 0 ? (
      <div className="flex flex-col gap-1.5 p-2 bg-card/95 backdrop-blur-sm border rounded-lg shadow-lg mb-2 w-[320px] max-w-[calc(100vw-32px)]">
        {takenEntries.map((call) => (
          <CallCard key={call.id} call={call} onAnswer={() => {}} onReject={() => {}} />
        ))}
      </div>
    ) : null;

    if (collapsed) {
      return (
        <div
          ref={containerRef}
          style={{ position: "fixed", left: pos.x, top: pos.y, zIndex: 60 }}
          className="select-none"
        >
          {takenOverlay}
          <div className="flex items-stretch overflow-hidden rounded-lg border border-border/60 bg-card/95 shadow-lg backdrop-blur-sm">
            <div
              onMouseDown={onMouseDown}
              onTouchStart={onTouchStart}
              style={{ touchAction: "none" }}
              className="flex items-center gap-1.5 border-r border-border/60 px-2 py-2 text-muted-foreground cursor-grab active:cursor-grabbing"
              role="button"
              aria-label="Déplacer le terminal"
            >
              <GripVertical className="w-3.5 h-3.5" />
            </div>

            <button
              type="button"
              onClick={() => setCollapsed(false)}
              className="flex items-center gap-2 px-3 py-2 text-left transition-colors hover:bg-accent/60"
            >
              <RealtimeDot connected={realtimeConnected} />
              <Phone className="w-3.5 h-3.5 text-muted-foreground" />
              <span className="text-[11px] font-medium text-muted-foreground whitespace-nowrap">
                En veille
              </span>
              <Maximize2 className="w-3 h-3 text-muted-foreground" />
            </button>
          </div>
        </div>
      );
    }

    return (
      <div
        ref={containerRef}
        style={{ position: "fixed", left: pos.x, top: pos.y, zIndex: 60 }}
        className="w-[320px] max-w-[calc(100vw-32px)] flex flex-col select-none"
      >
        {takenOverlay}
        <div className="flex items-center justify-between rounded-t-lg border border-b-0 bg-card px-3 py-2">
          <div className="flex items-center gap-2">
            <div
              onMouseDown={onMouseDown}
              onTouchStart={onTouchStart}
              style={{ touchAction: "none" }}
              className="flex items-center gap-1 text-muted-foreground cursor-grab active:cursor-grabbing"
              role="button"
              aria-label="Déplacer le terminal"
            >
              <GripVertical className="w-3.5 h-3.5" />
            </div>
            <RealtimeDot connected={realtimeConnected} />
            <Phone className="w-4 h-4 text-muted-foreground" />
            <span className="text-xs font-semibold text-foreground">Terminal actif</span>
          </div>

          <button
            type="button"
            onClick={() => setCollapsed(true)}
            className="rounded p-0.5 transition-colors hover:bg-accent"
            title="Réduire"
          >
            <Minimize2 className="w-3.5 h-3.5 text-muted-foreground" />
          </button>
        </div>

        <div className="rounded-b-lg border bg-card/95 p-4 shadow-lg backdrop-blur-sm">
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
              <Phone className="w-4 h-4" />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-semibold text-foreground">Aucun appel entrant</p>
              <p className="text-xs text-muted-foreground">Le terminal reste en surveillance continue.</p>
              <p className="text-[11px] leading-relaxed text-muted-foreground">
                SOS citoyens, appels internes et appels opérateur seront affichés ici dès leur arrivée.
              </p>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const handleAnswer = (call: UnifiedCallItem) => {
    switch (call.source) {
      case "sos":
        onAnswerSOS(call.raw as QueueEntry);
        break;
      case "internal":
        onAnswerInternal(call.raw.id, call.raw.channel_name, call.raw.has_video ?? false);
        break;
      case "operator":
        onAnswerOperator(call.raw.id, call.raw.channel_name, call.callType);
        break;
      case "sip":
        onAnswerSip?.();
        break;
    }
  };

  const handleReject = (call: UnifiedCallItem) => {
    switch (call.source) {
      case "sos":
        onRejectSOS?.(call.raw as QueueEntry);
        break;
      case "internal":
        onRejectInternal(call.raw.id);
        break;
      case "operator":
        onRejectOperator(call.raw.id);
        break;
      case "sip":
        onRejectSip?.();
        break;
    }
  };

  const hasSOS = activeCalls.some(c => c.source === "sos");
  const hasInternal = activeCalls.some(c => c.source === "internal" || c.source === "operator");
  const criticalCount = activeCalls.filter(c => c.priority === "critical").length;

  // ─── Collapsed badge mode ──────────────────────────────────────────────
  if (collapsed) {
    return (
      <div
        ref={containerRef}
        style={{ position: "fixed", left: pos.x, top: pos.y, zIndex: 60 }}
        className="select-none"
      >
        <div
          onMouseDown={onMouseDown}
          onTouchStart={onTouchStart}
          onClick={handleBadgeClick}
          style={{ touchAction: "none" }}
          className={cn(
            "flex items-center gap-2 px-3 py-2 rounded-lg border cursor-grab active:cursor-grabbing",
            "bg-card/95 backdrop-blur-sm shadow-lg transition-all",
            hasSOS && "border-destructive/40 animate-pulse",
            hasInternal && !hasSOS && "border-warning/40",
            !hasSOS && !hasInternal && "border-border",
          )}
        >
          <div className="relative">
            <Phone className={cn("w-4 h-4", hasSOS ? "text-destructive" : "text-foreground")} />
            <span className={cn(
              "absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full text-[9px] font-bold flex items-center justify-center",
              criticalCount > 0
                ? "bg-destructive text-destructive-foreground"
                : "bg-primary text-primary-foreground",
            )}>
              {activeCalls.length}
            </span>
          </div>
          <span className="text-xs font-medium text-foreground whitespace-nowrap">
            {activeCalls.length} appel{activeCalls.length > 1 ? "s" : ""}
          </span>
          <Maximize2 className="w-3 h-3 text-muted-foreground" />
        </div>
      </div>
    );
  }

  // ─── Expanded mode ─────────────────────────────────────────────────────
  return (
    <div
      ref={containerRef}
      style={{ position: "fixed", left: pos.x, top: pos.y, zIndex: 60 }}
      className="w-[340px] max-h-[calc(100vh-100px)] flex flex-col select-none"
    >
      {/* Drag handle / header */}
      <div
        onMouseDown={onMouseDown}
        onTouchStart={onTouchStart}
        style={{ touchAction: "none" }}
        className={cn(
          "flex items-center justify-between px-3 py-2 rounded-t-lg border border-b-0 cursor-grab active:cursor-grabbing transition-colors",
          "bg-card hover:bg-accent/50",
          criticalCount > 0 && "bg-destructive/10 border-destructive/30",
        )}
      >
        <div className="flex items-center gap-2">
          <GripVertical className="w-3.5 h-3.5 text-muted-foreground" />
          <RealtimeDot connected={realtimeConnected} />
          <Phone className={cn("w-4 h-4", criticalCount > 0 ? "text-destructive" : "text-foreground")} />
          <span className="text-xs font-semibold text-foreground">
            Appels entrants
          </span>
          <Badge
            variant="outline"
            className={cn(
              "text-[10px] px-1.5 py-0 h-4",
              criticalCount > 0
                ? "bg-destructive/10 text-destructive border-destructive/30"
                : "bg-primary/10 text-primary border-primary/30",
            )}
          >
            {activeCalls.length}
          </Badge>
        </div>
        <button
          onClick={() => setCollapsed(true)}
          className="p-0.5 rounded hover:bg-muted transition-colors"
          title="Réduire"
        >
          <Minimize2 className="w-3.5 h-3.5 text-muted-foreground" />
        </button>
      </div>

      {/* Call list */}
      <div className="flex flex-col gap-1.5 p-2 bg-card/95 backdrop-blur-sm border border-t-0 rounded-b-lg overflow-y-auto max-h-[400px] shadow-lg">
        {unifiedCalls.map((call) => (
          <CallCard
            key={call.id}
            call={call}
            onAnswer={handleAnswer}
            onReject={handleReject}
          />
        ))}
      </div>
    </div>
  );
}
