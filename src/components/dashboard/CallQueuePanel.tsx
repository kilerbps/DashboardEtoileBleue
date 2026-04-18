/**
 * ============================================================================
 * CallQueuePanel — File d'attente dynamique (présentationnel)
 * ============================================================================
 *
 * Composant purement présentationnel : reçoit queue, stats et myAssignedCalls
 * en props depuis CallCenterModule (qui les reçoit d'Index via displayQueue).
 * Aucune requête Supabase directe — source de vérité unique.
 * ============================================================================
 */

import { useState, useEffect } from "react";
import { Phone, Clock, AlertTriangle, ChevronDown, ChevronUp, Zap, Flame, Shield, Activity, BellRing } from "lucide-react";
import { cn } from "@/lib/utils";
import { type QueueEntry, type QueueStats } from "@/hooks/useCallQueue";

interface CallQueuePanelProps {
  queue: QueueEntry[];
  stats: QueueStats;
  myAssignedCalls: QueueEntry[];
  onPickUpFromQueue: (entry: QueueEntry) => void;
  onSelectQueueEntry?: (entry: QueueEntry) => void;
}

/** Configuration visuelle par niveau de priorité */
const PRIORITY_CONFIG: Record<string, {
  label: string;
  color: string;
  bg: string;
  border: string;
  icon: typeof AlertTriangle;
}> = {
  critical: { label: "CRITIQUE", color: "text-critical", bg: "bg-critical/10", border: "border-critical/30", icon: Zap },
  high: { label: "HAUTE", color: "text-warning", bg: "bg-warning/10", border: "border-warning/30", icon: Flame },
  medium: { label: "MOYENNE", color: "text-primary", bg: "bg-primary/10", border: "border-primary/30", icon: Shield },
  low: { label: "BASSE", color: "text-muted-foreground", bg: "bg-muted", border: "border-border", icon: Activity },
};

const CATEGORY_LABELS: Record<string, string> = {
  medical: "Médical",
  fire: "Incendie",
  security: "Sécurité",
  rescue: "Sauvetage",
  general: "Général",
};

function formatWait(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  if (m < 60) return `${m}m${s > 0 ? ` ${s}s` : ""}`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}

export function CallQueuePanel({ queue, stats, myAssignedCalls, onPickUpFromQueue, onSelectQueueEntry }: CallQueuePanelProps) {
  const [expanded, setExpanded] = useState(true);
  const [now, setNow] = useState(Date.now());

  // Rafraîchir le temps d'attente chaque seconde
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const waitingCalls = queue;
  const hasContent = waitingCalls.length > 0 || myAssignedCalls.length > 0;

  if (!hasContent) return null;

  return (
    <div className="border border-border rounded-lg overflow-hidden bg-card">
      {/* ─── Appels auto-assignés à cet opérateur ─────────────────────────── */}
      {myAssignedCalls.length > 0 && (
        <div className="border-b-2 border-success/30">
          {myAssignedCalls.map((entry) => {
            const config = PRIORITY_CONFIG[entry.priority] || PRIORITY_CONFIG.medium;
            const Icon = config.icon;
            const waitSec = Math.round((now - new Date(entry.created_at).getTime()) / 1000);

            return (
              <div
                key={entry.id}
                className="flex items-center gap-2.5 px-3 py-2.5 bg-success/5 animate-pulse"
              >
                <BellRing className="w-4 h-4 text-success animate-bounce" />
                <Icon className={cn("w-3.5 h-3.5 shrink-0", config.color)} />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[10px] font-bold text-success uppercase">
                      Appel assigné automatiquement
                    </span>
                    <span className={cn("text-[8px] font-bold uppercase px-1 py-0.5 rounded", config.bg, config.color)}>
                      {config.label}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 mt-0.5">
                    <span className="text-[10px] font-medium text-foreground">
                      {entry.caller_name || "Appelant inconnu"}
                    </span>
                    {entry.caller_phone && (
                      <span className="text-[9px] text-muted-foreground font-mono">{entry.caller_phone}</span>
                    )}
                    <span className="text-[9px] text-muted-foreground">
                      {CATEGORY_LABELS[entry.category] || entry.category}
                    </span>
                    <span className="text-[9px] text-muted-foreground">
                      attente: {formatWait(waitSec)}
                    </span>
                  </div>
                </div>
                <button
                  onClick={() => onPickUpFromQueue(entry)}
                  className="flex items-center gap-1.5 px-3 py-2 bg-success text-white text-[11px] font-bold rounded-md hover:bg-success/90 transition-colors shrink-0 shadow-md animate-none"
                >
                  <Phone className="w-3.5 h-3.5" />
                  DÉCROCHER
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* ─── En-tête avec statistiques ────────────────────────────────────── */}
      {waitingCalls.length > 0 && (
        <>
          <button
            onClick={() => setExpanded(!expanded)}
            className="w-full flex items-center justify-between px-3 py-2 bg-warning/5 hover:bg-warning/10 transition-colors"
          >
            <div className="flex items-center gap-2">
              <div className="relative">
                <Phone className="w-4 h-4 text-warning" />
                {stats.criticalWaiting > 0 && (
                  <span className="absolute -top-1 -right-1 w-2 h-2 bg-critical rounded-full animate-pulse" />
                )}
              </div>
              <span className="text-xs font-semibold text-foreground">
                File d'attente
              </span>
              <span className={cn(
                "text-[10px] font-bold px-1.5 py-0.5 rounded-full",
                stats.totalWaiting > 10 ? "bg-critical text-white" :
                stats.totalWaiting > 5 ? "bg-warning text-white" :
                "bg-primary/10 text-primary"
              )}>
                {stats.totalWaiting}
              </span>
              {stats.totalAssigned > 0 && (
                <span className="text-[9px] text-success font-medium">
                  {stats.totalAssigned} assigné{stats.totalAssigned > 1 ? "s" : ""}
                </span>
              )}
            </div>
            <div className="flex items-center gap-3">
              {stats.criticalWaiting > 0 && (
                <span className="text-[9px] text-critical font-bold animate-pulse">
                  {stats.criticalWaiting} critique{stats.criticalWaiting > 1 ? "s" : ""}
                </span>
              )}
              <span className="text-[9px] text-muted-foreground">
                <Clock className="w-2.5 h-2.5 inline mr-0.5" />
                moy. {formatWait(stats.avgWaitSeconds)}
              </span>
              {expanded ? <ChevronUp className="w-3.5 h-3.5 text-muted-foreground" /> : <ChevronDown className="w-3.5 h-3.5 text-muted-foreground" />}
            </div>
          </button>

          {/* ─── Liste des appels en attente ──────────────────────────────── */}
          {expanded && (
            <div className="divide-y divide-border max-h-64 overflow-y-auto">
              {waitingCalls.map((entry, idx) => {
                const config = PRIORITY_CONFIG[entry.priority] || PRIORITY_CONFIG.medium;
                const Icon = config.icon;
                const waitSec = Math.round((now - new Date(entry.created_at).getTime()) / 1000);
                const isUrgent = waitSec > 120;

                return (
                    <div
                      key={entry.id}
                      onClick={() => onSelectQueueEntry?.(entry)}
                      className={cn(
                        "flex items-center gap-2.5 px-3 py-2 transition-colors cursor-pointer",
                        config.bg,
                        isUrgent && "animate-pulse"
                      )}
                    >
                    <div className={cn(
                      "w-5 h-5 flex items-center justify-center rounded-full text-[9px] font-bold border",
                      config.border, config.color
                    )}>
                      {idx + 1}
                    </div>
                    <Icon className={cn("w-3.5 h-3.5 shrink-0", config.color)} />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[10px] font-medium text-foreground truncate">
                          {entry.caller_name || "Appelant inconnu"}
                        </span>
                        <span className={cn("text-[8px] font-bold uppercase px-1 py-0.5 rounded", config.bg, config.color)}>
                          {config.label}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 mt-0.5">
                        {entry.caller_phone && (
                          <span className="text-[9px] text-muted-foreground font-mono">{entry.caller_phone}</span>
                        )}
                        <span className="text-[9px] text-muted-foreground">
                          {CATEGORY_LABELS[entry.category] || entry.category}
                        </span>
                      </div>
                    </div>
                    <span className={cn(
                      "text-[10px] font-mono shrink-0",
                      isUrgent ? "text-critical font-bold" : config.color
                    )}>
                      {formatWait(waitSec)}
                    </span>
                    <button
                      onClick={() => onPickUpFromQueue(entry)}
                      className="flex items-center gap-1 px-2.5 py-1.5 bg-success text-white text-[10px] font-bold rounded-md hover:bg-success/90 transition-colors shrink-0 shadow-sm"
                    >
                      <Phone className="w-3 h-3" />
                      Prendre
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {/* ─── Barre inférieure stats ───────────────────────────────────── */}
          {expanded && (
            <div className="flex items-center gap-3 px-3 py-1.5 bg-muted/30 border-t border-border text-[9px] text-muted-foreground">
              <span>⏱ Max: {formatWait(stats.longestWaitSeconds)}</span>
              <span>🔴 {stats.criticalWaiting} crit</span>
              <span>🟠 {stats.highWaiting} haute</span>
              <span>🔵 {stats.mediumWaiting} moy</span>
              <span>⚪ {stats.lowWaiting} basse</span>
            </div>
          )}
        </>
      )}
    </div>
  );
}
