/**
 * ============================================================================
 * GlobalCallAlertBanner — Bandeau d'alerte persistant pour les appels en attente
 * ============================================================================
 *
 * Visible sur TOUS les modules dès qu'un appel est en attente.
 * Affiche : nombre d'appels, priorité max, temps d'attente du plus ancien.
 * Actions : "Voir la file" et "Décrocher" le prochain appel prioritaire.
 * ============================================================================
 */

import { useEffect, useState } from "react";
import { PhoneCall, Clock, AlertTriangle, ChevronRight, PhoneIncoming } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import type { QueueEntry, QueueStats } from "@/hooks/useCallQueue";

interface GlobalCallAlertBannerProps {
  queue: QueueEntry[];
  stats: QueueStats;
  onViewQueue: () => void;
  onPickUpNext: () => void;
}

const PRIORITY_LABELS: Record<string, string> = {
  critical: "CRITIQUE",
  high: "HAUTE",
  medium: "MOYENNE",
  low: "BASSE",
};

const PRIORITY_ORDER: Record<string, number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
};

function formatWait(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}m${s > 0 ? `${s}s` : ""}`;
}

export function GlobalCallAlertBanner({ queue, stats, onViewQueue, onPickUpNext }: GlobalCallAlertBannerProps) {
  const [now, setNow] = useState(Date.now());
  const actionableCalls = queue.filter(q => q.status === "waiting" || q.status === "assigned");
  const actionableCount = actionableCalls.length;
  const hasAssignedCalls = actionableCount > stats.totalWaiting;

  // Live timer refresh every second
  useEffect(() => {
    if (actionableCount === 0) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [actionableCount]);

  if (actionableCount === 0) return null;

  const highestPriority = actionableCalls.reduce((best, q) => {
    const order = PRIORITY_ORDER[q.priority] ?? 2;
    return order < best.order ? { priority: q.priority, order } : best;
  }, { priority: "medium", order: 2 });

  const oldestCall = actionableCalls.reduce((oldest, q) => {
    const t = new Date(q.created_at).getTime();
    return t < oldest.time ? { time: t, entry: q } : oldest;
  }, { time: Infinity, entry: null as QueueEntry | null });

  const oldestWaitSeconds = oldestCall.entry
    ? Math.floor((now - new Date(oldestCall.entry.created_at).getTime()) / 1000)
    : 0;

  const isCritical = highestPriority.priority === "critical";
  const isHigh = highestPriority.priority === "high";
  const criticalActionableCount = actionableCalls.filter((entry) => entry.priority === "critical").length;

  return (
    <div
      className={cn(
        "flex items-center gap-2 px-3 py-2 border-b border-border transition-colors",
        isCritical && "bg-critical/15 border-critical/30",
        isHigh && !isCritical && "bg-warning/10 border-warning/30",
        !isCritical && !isHigh && "bg-primary/10 border-primary/30",
      )}
    >
      {/* Pulsing icon */}
      <div className="relative flex-shrink-0">
        <PhoneCall className={cn(
          "w-4 h-4",
          isCritical ? "text-critical" : isHigh ? "text-warning" : "text-primary"
        )} />
        {isCritical && (
          <span className="absolute -top-1 -right-1 flex h-2.5 w-2.5">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-critical opacity-75" />
            <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-critical" />
          </span>
        )}
      </div>

      {/* Info */}
      <div className="flex items-center gap-3 flex-1 min-w-0">
        <span className={cn(
          "text-xs font-bold uppercase tracking-wide",
          isCritical ? "text-critical" : isHigh ? "text-warning" : "text-primary"
        )}>
          {actionableCount} appel{actionableCount > 1 ? "s" : ""} {hasAssignedCalls ? "à traiter" : "en attente"}
        </span>

        <span className="h-3 w-px bg-border" />

        <div className="flex items-center gap-1 text-muted-foreground">
          <AlertTriangle className="w-3 h-3" />
          <span className="text-[10px] font-medium">
            Priorité {PRIORITY_LABELS[highestPriority.priority] || "MOYENNE"}
          </span>
        </div>

        <span className="h-3 w-px bg-border" />

        <div className="flex items-center gap-1 text-muted-foreground">
          <Clock className="w-3 h-3" />
          <span className="text-[10px] font-medium">
            Attente max : {formatWait(oldestWaitSeconds)}
          </span>
        </div>

        {criticalActionableCount > 0 && (
          <>
            <span className="h-3 w-px bg-border" />
            <span className="text-[10px] font-bold text-critical animate-pulse">
              {criticalActionableCount} CRITIQUE{criticalActionableCount > 1 ? "S" : ""}
            </span>
          </>
        )}
      </div>

      {/* Actions */}
      <div className="flex items-center gap-2 flex-shrink-0">
        <Button
          variant="ghost"
          size="sm"
          onClick={onViewQueue}
          className="h-7 text-[10px] gap-1 text-muted-foreground hover:text-foreground"
        >
          Voir la file <ChevronRight className="w-3 h-3" />
        </Button>
        <Button
          size="sm"
          onClick={onPickUpNext}
          className={cn(
            "h-7 text-[10px] gap-1",
            isCritical
              ? "bg-critical hover:bg-critical/90 text-destructive-foreground"
              : "bg-primary hover:bg-primary/90 text-primary-foreground"
          )}
        >
          <PhoneIncoming className="w-3 h-3" />
          Décrocher
        </Button>
      </div>
    </div>
  );
}
