/**
 * ============================================================================
 * QuickQueuePeek — Mini file d'attente flottante (bottom-right)
 * ============================================================================
 *
 * Widget compact affichant les 3 prochains appels en attente.
 * Repliable en une icône avec badge compteur.
 * Visible depuis tous les modules, disparaît si aucun appel en attente.
 * ============================================================================
 */

import { useState, useEffect } from "react";
import { PhoneCall, ChevronDown, ChevronUp, Clock, PhoneIncoming } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import type { QueueEntry } from "@/hooks/useCallQueue";

interface QuickQueuePeekProps {
  queue: QueueEntry[];
  onPickUp: (entry: QueueEntry) => void;
}

const PRIORITY_COLORS: Record<string, string> = {
  critical: "bg-critical text-destructive-foreground",
  high: "bg-warning text-warning-foreground",
  medium: "bg-primary text-primary-foreground",
  low: "bg-muted text-muted-foreground",
};

function formatWait(createdAt: string, now: number): string {
  const seconds = Math.floor((now - new Date(createdAt).getTime()) / 1000);
  if (seconds < 60) return `${seconds}s`;
  const m = Math.floor(seconds / 60);
  return `${m}m${seconds % 60 > 0 ? `${seconds % 60}s` : ""}`;
}

export function QuickQueuePeek({ queue, onPickUp }: QuickQueuePeekProps) {
  const [expanded, setExpanded] = useState(true);
  const [now, setNow] = useState(Date.now());

  const waitingCalls = queue.filter(q => q.status === "waiting").slice(0, 3);

  useEffect(() => {
    if (waitingCalls.length === 0) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [waitingCalls.length]);

  if (waitingCalls.length === 0) return null;

  const totalWaiting = queue.filter(q => q.status === "waiting").length;

  // Collapsed: just a floating icon with badge
  if (!expanded) {
    return (
      <button
        onClick={() => setExpanded(true)}
        className="fixed bottom-4 right-4 z-40 w-12 h-12 rounded-full bg-card border border-border shadow-lg flex items-center justify-center hover:bg-accent transition-colors group"
        title={`${totalWaiting} appel${totalWaiting > 1 ? "s" : ""} en attente`}
      >
        <PhoneCall className="w-5 h-5 text-primary group-hover:text-foreground transition-colors" />
        <span className="absolute -top-1 -right-1 flex items-center justify-center min-w-[18px] h-[18px] rounded-full bg-critical text-[10px] font-bold text-foreground">
          {totalWaiting}
        </span>
      </button>
    );
  }

  return (
    <div className="fixed bottom-4 right-4 z-40 w-72 bg-card border border-border rounded-lg shadow-xl overflow-hidden">
      {/* Header */}
      <div className="flex items-center justify-between px-3 py-2 border-b border-border bg-accent/30">
        <div className="flex items-center gap-2">
          <PhoneCall className="w-3.5 h-3.5 text-primary" />
          <span className="text-xs font-semibold text-foreground">
            File d'attente
          </span>
          <Badge variant="destructive" className="h-4 text-[9px] px-1.5">
            {totalWaiting}
          </Badge>
        </div>
        <button
          onClick={() => setExpanded(false)}
          className="w-6 h-6 flex items-center justify-center rounded hover:bg-accent text-muted-foreground hover:text-foreground transition-colors"
        >
          <ChevronDown className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Queue entries */}
      <div className="divide-y divide-border">
        {waitingCalls.map((entry) => (
          <div key={entry.id} className="flex items-center gap-2 px-3 py-2 hover:bg-accent/30 transition-colors group">
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-1.5">
                <span className={cn(
                  "inline-flex items-center px-1.5 py-px rounded text-[8px] font-bold uppercase",
                  PRIORITY_COLORS[entry.priority] || PRIORITY_COLORS.medium,
                )}>
                  {entry.priority === "critical" ? "CRIT" : entry.priority === "high" ? "HAUT" : entry.priority === "medium" ? "MOY" : "BAS"}
                </span>
                <span className="text-[11px] font-medium text-foreground truncate">
                  {entry.caller_name || "Inconnu"}
                </span>
              </div>
              <div className="flex items-center gap-1 mt-0.5 text-muted-foreground">
                <Clock className="w-2.5 h-2.5" />
                <span className="text-[9px]">{formatWait(entry.created_at, now)}</span>
                {entry.caller_phone && (
                  <>
                    <span className="text-[9px]">·</span>
                    <span className="text-[9px]">{entry.caller_phone}</span>
                  </>
                )}
              </div>
            </div>
            <Button
              size="sm"
              onClick={() => onPickUp(entry)}
              className="h-6 w-6 p-0 opacity-0 group-hover:opacity-100 transition-opacity bg-primary hover:bg-primary/90"
              title="Décrocher"
            >
              <PhoneIncoming className="w-3 h-3" />
            </Button>
          </div>
        ))}
      </div>

      {/* Footer if more calls */}
      {totalWaiting > 3 && (
        <div className="px-3 py-1.5 border-t border-border bg-accent/20">
          <span className="text-[9px] text-muted-foreground">
            +{totalWaiting - 3} autre{totalWaiting - 3 > 1 ? "s" : ""} en attente…
          </span>
        </div>
      )}
    </div>
  );
}
