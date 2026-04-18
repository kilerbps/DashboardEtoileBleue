/**
 * ============================================================================
 * NotificationCenter — Centre de notifications en temps réel
 * ============================================================================
 *
 * Panneau latéral affichant les alertes et événements en temps réel :
 * - Nouveaux signaux SOS entrants
 * - Changements de statut d'intervention
 * - Alertes système (batterie, réseau, etc.)
 * - Messages inter-opérateurs
 *
 * CONNEXION BACKEND :
 * En production, les notifications arrivent via WebSocket :
 *   - "sos:incoming" → nouveau signal SOS
 *   - "intervention:status" → changement de phase
 *   - "unit:alert" → alerte batterie / hors ligne
 *   - "system:message" → message système
 *
 * Les notifications doivent être persistées dans une table `notifications`
 * et marquées comme lues via PATCH /api/notifications/:id { read: true }.
 * ============================================================================
 */

import { useState, useEffect, useCallback } from "react";
import {
  Bell, X, AlertTriangle, Phone, Navigation, Battery,
  CheckCircle, Info, Trash2, Eye, ChevronRight,
  PhoneCall, Building2, User, Wifi,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { type SOSCall } from "@/types/models";

export type NotificationType = "sos" | "intervention" | "system" | "agent" | "battery" | "network";

export interface Notification {
  id: string;
  type: NotificationType;
  title: string;
  message: string;
  timestamp: Date;
  read: boolean;
  priority: "high" | "medium" | "low";
  /** ID de référence (call ID, unit ID, etc.) pour navigation contextuelle */
  referenceId?: string;
  /** Action à déclencher au clic */
  action?: string;
}

interface NotificationCenterProps {
  open: boolean;
  onClose: () => void;
  onNavigate?: (module: string, referenceId?: string) => void;
  activeCall?: SOSCall | null;
}

const typeIcons: Record<NotificationType, React.ElementType> = {
  sos: PhoneCall,
  intervention: Navigation,
  system: Info,
  agent: User,
  battery: Battery,
  network: Wifi,
};

const typeColors: Record<NotificationType, string> = {
  sos: "text-critical",
  intervention: "text-warning",
  system: "text-primary",
  agent: "text-foreground",
  battery: "text-warning",
  network: "text-critical",
};

const typeBg: Record<NotificationType, string> = {
  sos: "bg-critical/10",
  intervention: "bg-warning/10",
  system: "bg-primary/10",
  agent: "bg-accent",
  battery: "bg-warning/10",
  network: "bg-critical/10",
};

const priorityColors: Record<string, string> = {
  high: "border-l-critical",
  medium: "border-l-warning",
  low: "border-l-border",
};

/** Génère des notifications de démonstration */
function generateMockNotifications(): Notification[] {
  return [
    {
      id: "NOTIF-001", type: "sos", title: "Signal SOS Entrant",
      message: "Mbala Musasa — Appel vidéo d'urgence depuis Gombe",
      timestamp: new Date(Date.now() - 45000), read: false, priority: "high",
      referenceId: "SOS-2024-0891", action: "callcenter",
    },
    {
      id: "NOTIF-002", type: "sos", title: "Signal SOS Entrant",
      message: "Mwamba Tshilombo — Appel audio depuis Masina",
      timestamp: new Date(Date.now() - 120000), read: false, priority: "high",
      referenceId: "SOS-2024-0892", action: "callcenter",
    },
    {
      id: "NOTIF-003", type: "intervention", title: "Unité Déployée",
      message: "BRAVO-02 en route vers Av. Kabinda, Masina",
      timestamp: new Date(Date.now() - 300000), read: true, priority: "medium",
      referenceId: "INT-2024-0442", action: "dispatch",
    },
    {
      id: "NOTIF-004", type: "intervention", title: "Intervention Résolue",
      message: "ALPHA-01 a résolu l'intervention INT-2024-0440",
      timestamp: new Date(Date.now() - 3600000), read: true, priority: "low",
      referenceId: "INT-2024-0440", action: "analytics",
    },
    {
      id: "NOTIF-005", type: "battery", title: "Batterie Faible",
      message: "BRAVO-03 (Cap. Mpolo) — Batterie à 12%",
      timestamp: new Date(Date.now() - 600000), read: false, priority: "medium",
      referenceId: "mp5-008", action: "fleet",
    },
    {
      id: "NOTIF-006", type: "network", title: "Perte de Connexion",
      message: "BRAVO-03 hors ligne — Dernier signal il y a 10 min",
      timestamp: new Date(Date.now() - 900000), read: false, priority: "high",
      referenceId: "mp5-008", action: "fleet",
    },
    {
      id: "NOTIF-007", type: "system", title: "Mise à jour Système",
      message: "Version 3.2.2 disponible pour les tablettes terrain",
      timestamp: new Date(Date.now() - 7200000), read: true, priority: "low",
    },
    {
      id: "NOTIF-008", type: "agent", title: "Nouvel Agent Enregistré",
      message: "Sgt-Chef Lukusa Daniel ajouté au registre",
      timestamp: new Date(Date.now() - 14400000), read: true, priority: "low",
      action: "agents",
    },
  ];
}

function timeSince(date: Date): string {
  const seconds = Math.floor((Date.now() - date.getTime()) / 1000);
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h`;
  return `${Math.floor(seconds / 86400)}j`;
}

export function NotificationCenter({ open, onClose, onNavigate }: NotificationCenterProps) {
  const [notifications, setNotifications] = useState<Notification[]>(generateMockNotifications);
  const [filter, setFilter] = useState<"all" | "unread">("all");

  /**
   * Simulation d'arrivée de nouvelles notifications.
   * En prod : écoute WebSocket pour chaque type.
   */
  useEffect(() => {
    if (!open) return;
    const interval = setInterval(() => {
      const types: NotificationType[] = ["sos", "intervention", "system", "battery"];
      const randomType = types[Math.floor(Math.random() * types.length)];
      const messages: Record<NotificationType, string> = {
        sos: "Nouveau signal SOS détecté dans le secteur",
        intervention: "Changement de statut d'intervention",
        system: "Alerte système opérationnel",
        battery: "Alerte batterie sur une unité terrain",
        agent: "Mise à jour du registre agents",
        network: "Fluctuation réseau détectée",
      };
      // Don't spam — only add occasionally
      if (Math.random() > 0.85) {
        setNotifications(prev => [{
          id: `NOTIF-${Date.now()}`,
          type: randomType,
          title: randomType === "sos" ? "Signal SOS" : "Événement",
          message: messages[randomType],
          timestamp: new Date(),
          read: false,
          priority: randomType === "sos" ? "high" : "medium",
        }, ...prev]);
      }
    }, 8000);
    return () => clearInterval(interval);
  }, [open]);

  const unreadCount = notifications.filter(n => !n.read).length;

  const markAsRead = useCallback((id: string) => {
    setNotifications(prev => prev.map(n => n.id === id ? { ...n, read: true } : n));
  }, []);

  const markAllRead = useCallback(() => {
    setNotifications(prev => prev.map(n => ({ ...n, read: true })));
  }, []);

  const deleteNotification = useCallback((id: string) => {
    setNotifications(prev => prev.filter(n => n.id !== id));
  }, []);

  const clearAll = useCallback(() => {
    setNotifications([]);
  }, []);

  const handleClick = useCallback((notif: Notification) => {
    markAsRead(notif.id);
    if (notif.action && onNavigate) {
      onNavigate(notif.action, notif.referenceId);
    }
  }, [markAsRead, onNavigate]);

  const filtered = filter === "unread"
    ? notifications.filter(n => !n.read)
    : notifications;

  if (!open) return null;

  return (
    <div className="fixed top-0 right-0 bottom-0 w-80 z-50 bg-card border-l border-border flex flex-col shadow-2xl">
      {/* En-tête */}
      <div className="p-3 border-b border-border flex items-center justify-between flex-shrink-0">
        <div className="flex items-center gap-2">
          <Bell className="w-4 h-4 text-foreground" />
          <h2 className="text-xs font-semibold text-foreground">Notifications</h2>
          {unreadCount > 0 && (
            <span className="flex items-center justify-center min-w-[16px] h-4 px-1 bg-critical text-[9px] font-bold text-foreground">
              {unreadCount}
            </span>
          )}
        </div>
        <button onClick={onClose} className="p-1 hover:bg-accent text-muted-foreground hover:text-foreground transition-colors">
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Filtres et actions */}
      <div className="px-3 py-1.5 border-b border-border flex items-center justify-between flex-shrink-0">
        <div className="flex gap-1">
          <button onClick={() => setFilter("all")}
            className={cn("px-2 py-0.5 text-[9px] font-medium transition-colors",
              filter === "all" ? "bg-primary/10 text-primary" : "text-muted-foreground hover:text-foreground"
            )}>Toutes</button>
          <button onClick={() => setFilter("unread")}
            className={cn("px-2 py-0.5 text-[9px] font-medium transition-colors",
              filter === "unread" ? "bg-primary/10 text-primary" : "text-muted-foreground hover:text-foreground"
            )}>Non lues ({unreadCount})</button>
        </div>
        <div className="flex gap-1">
          <button onClick={markAllRead}
            className="text-[9px] text-muted-foreground hover:text-foreground transition-colors flex items-center gap-0.5">
            <Eye className="w-2.5 h-2.5" /> Tout lire
          </button>
          <button onClick={clearAll}
            className="text-[9px] text-muted-foreground hover:text-critical transition-colors flex items-center gap-0.5 ml-2">
            <Trash2 className="w-2.5 h-2.5" /> Vider
          </button>
        </div>
      </div>

      {/* Liste */}
      <div className="flex-1 overflow-y-auto">
        {filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-center p-6">
            <Bell className="w-8 h-8 text-muted-foreground/20 mb-3" />
            <p className="text-[10px] text-muted-foreground">Aucune notification</p>
          </div>
        ) : (
          filtered.map(notif => {
            const Icon = typeIcons[notif.type];
            return (
              <div
                key={notif.id}
                onClick={() => handleClick(notif)}
                className={cn(
                  "border-b border-border/50 px-3 py-2.5 cursor-pointer transition-colors border-l-2",
                  priorityColors[notif.priority],
                  notif.read ? "bg-transparent hover:bg-accent/30" : "bg-primary/3 hover:bg-primary/5"
                )}
              >
                <div className="flex items-start gap-2">
                  <div className={cn("w-6 h-6 flex items-center justify-center flex-shrink-0 mt-0.5", typeBg[notif.type])}>
                    <Icon className={cn("w-3 h-3", typeColors[notif.type])} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-1">
                      <span className={cn("text-[10px] font-semibold",
                        notif.read ? "text-muted-foreground" : "text-foreground"
                      )}>{notif.title}</span>
                      <span className="text-[9px] text-muted-foreground flex-shrink-0">{timeSince(notif.timestamp)}</span>
                    </div>
                    <p className={cn("text-[9px] mt-0.5 leading-relaxed",
                      notif.read ? "text-muted-foreground/70" : "text-muted-foreground"
                    )}>{notif.message}</p>
                    {notif.action && (
                      <div className="flex items-center gap-0.5 mt-1 text-[8px] text-primary">
                        <span>Ouvrir</span>
                        <ChevronRight className="w-2 h-2" />
                      </div>
                    )}
                  </div>
                  {!notif.read && (
                    <div className="w-1.5 h-1.5 rounded-full bg-primary flex-shrink-0 mt-2" />
                  )}
                  <button
                    onClick={e => { e.stopPropagation(); deleteNotification(notif.id); }}
                    className="p-0.5 text-muted-foreground/40 hover:text-critical opacity-0 group-hover:opacity-100 transition-all flex-shrink-0"
                  >
                    <X className="w-2.5 h-2.5" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

/** Bouton de notification pour la sidebar / barre KPI */
export function NotificationBadge({
  count,
  onClick,
}: {
  count: number;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className="relative p-2 min-w-[32px] min-h-[32px] flex items-center justify-center hover:bg-accent text-muted-foreground hover:text-foreground transition-colors"
      title="Notifications"
    >
      <Bell className="w-4 h-4" />
      {count > 0 && (
        <span className="absolute top-0.5 right-0.5 flex items-center justify-center min-w-[16px] h-[16px] px-1 bg-critical text-[9px] font-bold text-white rounded-full leading-none">
          {count > 99 ? "99+" : count}
        </span>
      )}
    </button>
  );
}
