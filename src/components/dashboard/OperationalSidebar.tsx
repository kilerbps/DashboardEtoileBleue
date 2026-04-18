/**
 * ============================================================================
 * OperationalSidebar — Navigation + Profil + Notifications
 * ============================================================================
 *
 * Barre latérale de 260px (rétractable à 48px).
 * Inclut le profil opérateur et le bouton de notifications.
 *
 * CONNEXION BACKEND :
 * - `pendingCalls` : WebSocket "sos:count"
 * - `unreadNotifications` : WebSocket "notifications:count"
 * - Rôles opérateur : filtrent les modules visibles
 * ============================================================================
 */

import { useState } from "react";
import { cn } from "@/lib/utils";
import { useAuth } from "@/contexts/AuthContext";
import { UserProfilePanel } from "./UserProfilePanel";
import { NotificationBadge } from "./NotificationCenter";
import type { ModuleId } from "@/pages/Index";
import {
  Radar, PhoneCall, Truck, Users, BarChart3,
  ChevronLeft, ChevronRight, Shield, Building2, UserCheck,
  LogOut, User, ChevronUp, Sun, Moon, Bell, History, MessageSquare, MapPinned, Database, Headphones,
} from "lucide-react";
import { useTheme } from "@/contexts/ThemeContext";
import { useSip } from "@/contexts/SipContext";

interface OperationalSidebarProps {
  activeModule: ModuleId;
  onModuleChange: (module: ModuleId) => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  pendingCalls: number;
  hasCriticalCalls?: boolean;
  oldestWaitLabel?: string;
  onOpenNotifications?: () => void;
  unreadNotifications?: number;
}

type OperatorRole = "admin" | "superviseur" | "operateur" | "regulateur";

const modules: { id: ModuleId; label: string; shortLabel: string; icon: React.ElementType; section: string; roles?: OperatorRole[] }[] = [
  { id: "radar", label: "Radar d'Urgence", shortLabel: "Radar", icon: Radar, section: "COMMANDEMENT" },
  { id: "callcenter", label: "Centre d'Appels", shortLabel: "Appels", icon: PhoneCall, section: "COMMANDEMENT" },
  { id: "fleet", label: "Gestion Flotte", shortLabel: "Flotte", icon: Truck, section: "RESSOURCES" },
  { id: "personnel", label: "Personnel", shortLabel: "Person.", icon: UserCheck, section: "RESSOURCES", roles: ["admin", "superviseur"] },
  { id: "structures", label: "Structures Sanitaires", shortLabel: "Struct.", icon: Building2, section: "RESSOURCES", roles: ["admin", "superviseur"] },
  { id: "directory", label: "Répertoire Utilisateurs", shortLabel: "Répert.", icon: Users, section: "DONNÉES" },
  { id: "signalements", label: "Signalements & Plaintes", shortLabel: "Signal.", icon: Shield, section: "DONNÉES" },
  { id: "citizen-notifications", label: "Notifications Citoyens", shortLabel: "Notifs", icon: Bell, section: "DONNÉES" },
  { id: "call-history", label: "Historique Appels", shortLabel: "Histo.", icon: History, section: "DONNÉES" },
  { id: "analytics", label: "Analytiques", shortLabel: "Stats", icon: BarChart3, section: "ANALYSE", roles: ["admin", "superviseur"] },
  { id: "team", label: "Équipe du Centre", shortLabel: "Équipe", icon: Users, section: "ANALYSE", roles: ["admin", "superviseur"] },
  { id: "sos-config", label: "Config Questionnaire SOS", shortLabel: "SOS Q.", icon: MessageSquare, section: "CONFIGURATION", roles: ["admin"] },
  { id: "zones-config", label: "Zones Opérationnelles", shortLabel: "Zones", icon: MapPinned, section: "CONFIGURATION", roles: ["admin"] },
  { id: "dhis2-sync", label: "Interopérabilité & API", shortLabel: "API", icon: Database, section: "CONFIGURATION", roles: ["admin"] },
  { id: "sip-config", label: "Téléphonie PBX/SIP", shortLabel: "PBX", icon: Headphones, section: "CONFIGURATION", roles: ["admin"] },
];

export function OperationalSidebar({
  activeModule, onModuleChange, collapsed, onToggleCollapse, pendingCalls,
  hasCriticalCalls = false, oldestWaitLabel,
  onOpenNotifications, unreadNotifications = 0,
}: OperationalSidebarProps) {
  const { operator, logout } = useAuth();
  const { theme, toggleTheme, isDark } = useTheme();
  const { registrationState, config: sipConfig, reconnectAttempt, maxReconnectAttempts } = useSip();
  const [showProfileMenu, setShowProfileMenu] = useState(false);
  const [showProfilePanel, setShowProfilePanel] = useState(false);
  const userRole = operator?.role as OperatorRole | undefined;
  const visibleModules = modules.filter(m => !m.roles || (userRole && m.roles.includes(userRole)));
  const sections = [...new Set(visibleModules.map(m => m.section))];

  const initials = operator ? `${operator.firstName[0]}${operator.lastName[0]}` : "OP";

  return (
    <>
      <aside className={cn(
        "h-screen flex flex-col border-r border-border bg-sidebar transition-all duration-200 flex-shrink-0 relative",
        collapsed ? "w-14" : "w-[260px]"
      )}>
        {/* En-tête */}
        <div className={cn("h-14 flex items-center justify-between px-3 border-b border-border bg-gradient-to-r from-sidebar to-sidebar", collapsed && "px-2")}>
          {!collapsed && (
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-md bg-primary flex items-center justify-center shadow-sm overflow-hidden">
                <img src="/logo-etoile.svg" alt="Étoile Bleue" className="w-6 h-6" />
              </div>
              <div>
                <div className="text-xs font-bold tracking-wider text-foreground leading-none">PABX</div>
                <div className="text-[9px] text-muted-foreground tracking-wide leading-none mt-0.5">ÉTOILE BLEUE · RDC</div>
              </div>
            </div>
          )}
          {collapsed && (
            <div className="w-8 h-8 rounded-md bg-primary flex items-center justify-center mx-auto shadow-sm overflow-hidden">
              <img src="/logo-etoile.svg" alt="Étoile Bleue" className="w-6 h-6" />
            </div>
          )}
          <div className="flex items-center gap-1">
            {onOpenNotifications && (
              <NotificationBadge count={unreadNotifications} onClick={onOpenNotifications} />
            )}
            <button
              onClick={onToggleCollapse}
              className="w-7 h-7 flex items-center justify-center rounded-md hover:bg-accent text-muted-foreground hover:text-foreground transition-colors"
              title={collapsed ? "Étendre le menu" : "Réduire le menu"}
            >
              {collapsed ? <ChevronRight className="w-3.5 h-3.5" /> : <ChevronLeft className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>

        {/* Indicateur système */}
        <div className={cn("px-2.5 py-1 border-b border-border space-y-0.5", collapsed && "px-1.5")}>
          <div className="flex items-center gap-1.5">
            <span className="relative flex h-1.5 w-1.5">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-success opacity-75" />
              <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-success" />
            </span>
            {!collapsed && <span className="text-[10px] text-muted-foreground uppercase tracking-wider">Opérationnel</span>}
          </div>
          {sipConfig.enabled && (
            <div className="flex items-center gap-1.5">
              <span className={cn(
                "relative flex h-1.5 w-1.5 rounded-full",
                registrationState === "registered" ? "bg-success" :
                registrationState === "registering" ? "bg-warning animate-pulse" :
                registrationState === "reconnecting" ? "bg-warning animate-pulse" :
                registrationState === "error" ? "bg-destructive" : "bg-muted-foreground"
              )} />
              {!collapsed && (
                <span className="text-[10px] text-muted-foreground uppercase tracking-wider">
                  PBX {registrationState === "registered" ? "Connecté" :
                       registrationState === "registering" ? "Connexion..." :
                       registrationState === "reconnecting" ? `Reconnexion (${reconnectAttempt}/${maxReconnectAttempts})` :
                       registrationState === "error" ? "Erreur" : "Off"}
                </span>
              )}
            </div>
          )}
        </div>

        {/* Navigation */}
        <nav className="flex-1 overflow-y-auto py-1">
          {sections.map(section => (
            <div key={section} className="mb-0.5">
              {!collapsed && <div className="px-2.5 py-1 text-[10px] font-semibold text-muted-foreground tracking-widest">{section}</div>}
              {visibleModules.filter(m => m.section === section).map(mod => {
                const isActive = activeModule === mod.id;
                const Icon = mod.icon;
                return (
                  <button key={mod.id} onClick={() => onModuleChange(mod.id)}
                    className={cn(
                      "w-full flex items-center gap-2 px-2.5 py-1.5 text-[12px] transition-all duration-100 relative",
                      collapsed && "justify-center px-0",
                      isActive
                        ? "text-primary bg-sidebar-accent"
                        : "text-sidebar-foreground hover:text-foreground hover:bg-sidebar-accent/50"
                    )}>
                    {isActive && <div className="absolute left-0 top-0 bottom-0 w-[2px] bg-primary" />}
                    <Icon className="w-4 h-4 flex-shrink-0" />
                    {!collapsed && <span className="truncate">{mod.label}</span>}
                    {mod.id === "callcenter" && pendingCalls > 0 && (
                      <div className={cn("flex items-center gap-1", collapsed ? "absolute -top-0.5 -right-0.5" : "ml-auto")}>
                        {hasCriticalCalls && (
                          <span className="relative flex h-2 w-2">
                            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-critical opacity-75" />
                            <span className="relative inline-flex rounded-full h-2 w-2 bg-critical" />
                          </span>
                        )}
                        <span className={cn(
                          "flex items-center justify-center min-w-[18px] h-[18px] rounded-full bg-critical text-[10px] font-bold text-foreground",
                        )}>{pendingCalls}</span>
                        {!collapsed && oldestWaitLabel && (
                          <span className="text-[11px] text-muted-foreground">{oldestWaitLabel}</span>
                        )}
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>

        {/* Theme toggle */}
        <div className={cn("border-t border-border px-1.5 py-1", collapsed && "px-1")}>
          <button
            onClick={toggleTheme}
            className={cn("w-full flex items-center gap-1.5 p-1 hover:bg-accent transition-colors text-muted-foreground hover:text-foreground rounded", collapsed && "justify-center")}
            title={isDark ? "Mode clair" : "Mode sombre"}
          >
            {isDark ? <Sun className="w-4 h-4 flex-shrink-0" /> : <Moon className="w-4 h-4 flex-shrink-0" />}
            {!collapsed && <span className="text-[11px]">{isDark ? "Mode Clair" : "Mode Sombre"}</span>}
          </button>
        </div>

        {/* Profil opérateur */}
        <div className="border-t border-border p-2 relative">
          <button
            onClick={() => setShowProfileMenu(!showProfileMenu)}
            className={cn("w-full flex items-center gap-2 p-1 rounded-lg hover:bg-accent/60 transition-all duration-150", collapsed && "justify-center p-1")}
          >
            <div className="relative flex-shrink-0">
              <div className="w-7 h-7 rounded-full bg-gradient-to-br from-primary/20 to-accent ring-2 ring-primary/30 flex items-center justify-center text-[10px] font-semibold text-foreground">
                {initials}
              </div>
              <span className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full bg-success border-2 border-sidebar" />
            </div>
            {!collapsed && (
              <>
                <div className="min-w-0 text-left flex-1">
                   <div className="text-[12px] font-medium text-foreground truncate">
                    {operator ? `${operator.firstName} ${operator.lastName[0]}.` : "Opérateur"}
                  </div>
                  <span className="inline-block mt-0.5 px-1.5 py-px rounded-full bg-accent text-[9px] font-medium text-muted-foreground uppercase tracking-wide">
                    {operator?.poste || "Poste Central"}
                  </span>
                </div>
                <ChevronUp className={cn("w-3.5 h-3.5 text-muted-foreground ml-auto transition-transform duration-200", !showProfileMenu && "rotate-180")} />
              </>
            )}
          </button>

          {showProfileMenu && (
            <div className={cn("absolute bottom-full left-1 right-1 mb-2 bg-card border border-border rounded-xl shadow-xl z-50 overflow-hidden", collapsed && "left-0 w-44")}>
              <button
                onClick={() => { setShowProfileMenu(false); setShowProfilePanel(true); }}
                className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-[13px] text-foreground hover:bg-accent/60 transition-colors"
              >
                <User className="w-4 h-4" /> Mon Profil
              </button>
              <div className="border-t border-border/50 mx-2" />
              <button
                onClick={() => { setShowProfileMenu(false); logout(); }}
                className="w-full flex items-center gap-2.5 px-3.5 py-2.5 text-[13px] text-critical hover:bg-critical/10 transition-colors"
              >
                <LogOut className="w-4 h-4" /> Déconnexion
              </button>
            </div>
          )}
        </div>
      </aside>

      {/* Bouton d'expansion visible en permanence quand collapsed */}
      {collapsed && (
        <button
          onClick={onToggleCollapse}
          className="fixed left-14 top-3 z-50 w-6 h-6 flex items-center justify-center bg-card border border-border hover:bg-accent text-muted-foreground hover:text-foreground transition-colors shadow-md"
          title="Étendre le menu"
        >
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
      )}

      <UserProfilePanel open={showProfilePanel} onClose={() => setShowProfilePanel(false)} />
    </>
  );
}
