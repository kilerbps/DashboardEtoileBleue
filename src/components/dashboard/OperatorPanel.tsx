/**
 * OperatorPanel — Liste des opérateurs connectés au centre
 * Unifié sur users_directory
 */

import { useState, useEffect } from "react";
import { Phone, Video, PhoneForwarded, User, Search, X, Clock, Users, Filter } from "lucide-react";
import { cn } from "@/lib/utils";
import { supabase } from "@/integrations/supabase/client";
import { useQuery, useQueryClient } from "@tanstack/react-query";

const SPECIALTY_OPTIONS = [
  { value: "medical", label: "Médical" },
  { value: "trauma", label: "Trauma" },
  { value: "fire", label: "Incendie" },
  { value: "security", label: "Sécurité" },
  { value: "rescue", label: "Sauvetage" },
  { value: "pediatric", label: "Pédiatrie" },
  { value: "cardiac", label: "Cardiaque" },
  { value: "psych", label: "Psy/Crisis" },
];

const SPECIALTY_COLORS: Record<string, string> = {
  medical: "bg-primary/10 text-primary border-primary/20",
  trauma: "bg-critical/10 text-critical border-critical/20",
  fire: "bg-warning/10 text-warning border-warning/20",
  security: "bg-accent text-accent-foreground border-border",
  rescue: "bg-success/10 text-success border-success/20",
  pediatric: "bg-primary/10 text-primary border-primary/20",
  cardiac: "bg-critical/10 text-critical border-critical/20",
  psych: "bg-muted text-muted-foreground border-border",
};

interface Operator {
  id: string;
  full_name: string;
  role: string;
  status: string;
  avatar_url: string | null;
  phone: string | null;
  badge_number: string | null;
  is_on_call: boolean;
  active_call_id: string | null;
  last_seen_at: string | null;
  specialties: string[];
}

interface OperatorPanelProps {
  open: boolean;
  onClose: () => void;
  onCallOperator?: (operatorId: string, name: string, type: "audio" | "video") => void;
  onTransferCall?: (operatorId: string, name: string) => void;
  activeCallId?: string | null;
  currentUserId?: string;
  fullScreen?: boolean;
}

export function OperatorPanel({ open, onClose, onCallOperator, onTransferCall, activeCallId, currentUserId, fullScreen }: OperatorPanelProps) {
  const [search, setSearch] = useState("");
  const [filterSpecialty, setFilterSpecialty] = useState<string | null>(null);
  const queryClient = useQueryClient();

  const { data: operators = [] } = useQuery({
    queryKey: ["users-directory-operators"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("users_directory")
        .select("*")
        .in("role", ["call_center", "superviseur", "admin"])
        .order("last_name");
      if (error) throw error;
      return (data || []).map((d: any) => ({
        id: d.id,
        full_name: `${d.first_name} ${d.last_name}`.trim(),
        role: d.role,
        status: d.status || "offline",
        avatar_url: d.photo_url,
        phone: d.phone,
        badge_number: d.matricule,
        is_on_call: d.is_on_call || false,
        active_call_id: d.active_call_id,
        last_seen_at: d.last_seen_at,
        specialties: d.specialties || [],
      })) as Operator[];
    },
    refetchInterval: 5000,
  });

  useEffect(() => {
    const channel = supabase
      .channel(`operators-presence-${Date.now()}-${Math.random().toString(36).slice(2,7)}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "users_directory" }, () => {
        queryClient.invalidateQueries({ queryKey: ["users-directory-operators"] });
      })
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [queryClient]);

  const filteredOps = operators.filter(o => {
    if (o.id === currentUserId) return false;
    if (!o.full_name.toLowerCase().includes(search.toLowerCase())) return false;
    if (filterSpecialty && !(o.specialties || []).includes(filterSpecialty)) return false;
    return true;
  });

  const onlineOps = filteredOps.filter(o => o.status === "online");
  const offlineOps = filteredOps.filter(o => o.status !== "online");

  if (!open) return null;

  const timeSince = (dateStr: string | null) => {
    if (!dateStr) return "";
    const diff = Date.now() - new Date(dateStr).getTime();
    const mins = Math.floor(diff / 60000);
    if (mins < 1) return "à l'instant";
    if (mins < 60) return `il y a ${mins}min`;
    return `il y a ${Math.floor(mins / 60)}h`;
  };

  const specialtyFilter = (
    <div className="flex items-center gap-1.5 flex-wrap">
      <button
        onClick={() => setFilterSpecialty(null)}
        className={cn(
          "text-[10px] px-2 py-1 rounded-full border transition-colors",
          !filterSpecialty ? "bg-primary text-primary-foreground border-primary" : "bg-muted text-muted-foreground border-border hover:border-primary/50"
        )}
      >
        Tous
      </button>
      {SPECIALTY_OPTIONS.map(s => (
        <button
          key={s.value}
          onClick={() => setFilterSpecialty(filterSpecialty === s.value ? null : s.value)}
          className={cn(
            "text-[10px] px-2 py-1 rounded-full border transition-colors",
            filterSpecialty === s.value
              ? "bg-primary text-primary-foreground border-primary"
              : cn("hover:border-primary/50", SPECIALTY_COLORS[s.value] || "bg-muted text-muted-foreground border-border")
          )}
        >
          {s.label}
        </button>
      ))}
    </div>
  );

  if (fullScreen) {
    return (
      <div className="h-full flex flex-col bg-background">
        <div className="px-6 py-4 border-b border-border">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-primary/10 flex items-center justify-center rounded-lg">
                <Users className="w-5 h-5 text-primary" />
              </div>
              <div>
                <h2 className="text-base font-semibold text-foreground">Équipe du Centre</h2>
                <p className="text-xs text-muted-foreground">
                  {onlineOps.length} en ligne · {offlineOps.length} hors ligne · {operators.length} total
                </p>
              </div>
            </div>
          </div>
        </div>

        <div className="px-6 py-3 border-b border-border space-y-2">
          <div className="flex items-center gap-2 px-3 py-2 bg-muted rounded-lg border border-border max-w-md">
            <Search className="w-4 h-4 text-muted-foreground" />
            <input type="text" value={search} onChange={e => setSearch(e.target.value)} placeholder="Rechercher un opérateur..." className="flex-1 bg-transparent text-sm text-foreground placeholder:text-muted-foreground/50 focus:outline-none" />
          </div>
          <div className="flex items-center gap-2">
            <Filter className="w-3.5 h-3.5 text-muted-foreground" />
            {specialtyFilter}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-6">
          {onlineOps.length > 0 && (
            <div className="mb-6">
              <div className="text-xs uppercase tracking-wider text-muted-foreground font-semibold mb-3 flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-success" />
                En ligne ({onlineOps.length})
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
                {onlineOps.map(op => (
                  <OperatorCard key={op.id} operator={op} activeCallId={activeCallId} onCall={onCallOperator} onTransfer={onTransferCall} timeSince={timeSince} />
                ))}
              </div>
            </div>
          )}
          {offlineOps.length > 0 && (
            <div>
              <div className="text-xs uppercase tracking-wider text-muted-foreground font-semibold mb-3 flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-muted-foreground/40" />
                Hors ligne ({offlineOps.length})
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
                {offlineOps.map(op => (
                  <OperatorCard key={op.id} operator={op} activeCallId={activeCallId} onCall={onCallOperator} onTransfer={onTransferCall} timeSince={timeSince} disabled />
                ))}
              </div>
            </div>
          )}
          {filteredOps.length === 0 && (
            <div className="text-center py-16">
              <User className="w-12 h-12 text-muted-foreground/20 mx-auto mb-3" />
              <p className="text-sm text-muted-foreground">Aucun opérateur trouvé</p>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm">
      <div className="w-full max-w-md bg-card border border-border rounded-lg shadow-2xl max-h-[80vh] flex flex-col">
        <div className="p-4 border-b border-border flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-foreground">Équipe du Centre</h3>
            <p className="text-[10px] text-muted-foreground mt-0.5">{onlineOps.length} en ligne · {offlineOps.length} hors ligne</p>
          </div>
          <button onClick={onClose} className="p-1.5 hover:bg-accent text-muted-foreground rounded transition-colors">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-3 border-b border-border space-y-2">
          <div className="flex items-center gap-2 px-2.5 py-1.5 bg-muted rounded border border-border">
            <Search className="w-3.5 h-3.5 text-muted-foreground" />
            <input type="text" value={search} onChange={e => setSearch(e.target.value)} placeholder="Rechercher..." className="flex-1 bg-transparent text-xs text-foreground placeholder:text-muted-foreground/50 focus:outline-none" />
          </div>
          {specialtyFilter}
        </div>
        <div className="flex-1 overflow-y-auto p-2">
          {onlineOps.map(op => (
            <OperatorRow key={op.id} operator={op} activeCallId={activeCallId} onCall={onCallOperator} onTransfer={onTransferCall} timeSince={timeSince} />
          ))}
          {offlineOps.map(op => (
            <OperatorRow key={op.id} operator={op} activeCallId={activeCallId} onCall={onCallOperator} onTransfer={onTransferCall} timeSince={timeSince} disabled />
          ))}
          {filteredOps.length === 0 && (
            <div className="text-center py-8">
              <User className="w-8 h-8 text-muted-foreground/20 mx-auto mb-2" />
              <p className="text-[10px] text-muted-foreground">Aucun opérateur trouvé</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function SpecialtyBadges({ specialties }: { specialties: string[] }) {
  if (!specialties || specialties.length === 0) return null;
  return (
    <div className="flex items-center gap-0.5 flex-wrap mt-1">
      {specialties.map(s => (
        <span key={s} className={cn("text-[8px] px-1.5 py-0.5 rounded-full border font-medium", SPECIALTY_COLORS[s] || "bg-muted text-muted-foreground border-border")}>
          {SPECIALTY_OPTIONS.find(o => o.value === s)?.label || s}
        </span>
      ))}
    </div>
  );
}

function OperatorCard({ operator, activeCallId, onCall, onTransfer, timeSince, disabled }: { operator: Operator; activeCallId?: string | null; onCall?: (id: string, name: string, type: "audio" | "video") => void; onTransfer?: (id: string, name: string) => void; timeSince: (d: string | null) => string; disabled?: boolean; }) {
  const isOnCall = operator.is_on_call;
  return (
    <div className={cn("border border-border rounded-lg p-4 transition-colors", disabled ? "opacity-50 bg-muted/30" : "bg-card hover:bg-accent/30")}>
      <div className="flex items-start gap-3">
        <div className="relative">
          <div className="w-10 h-10 bg-accent flex items-center justify-center rounded-full">
            {operator.avatar_url ? <img src={operator.avatar_url} alt="" className="w-full h-full object-cover rounded-full" /> : <User className="w-5 h-5 text-muted-foreground" />}
          </div>
          <span className={cn("absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-card", operator.status === "online" ? "bg-success" : "bg-muted-foreground/40")} />
        </div>
        <div className="flex-1 min-w-0">
          <span className="text-sm font-medium text-foreground truncate block">{operator.full_name}</span>
          <div className="flex items-center gap-2 text-[10px] text-muted-foreground mt-0.5">
            <span className="capitalize">{operator.role}</span>
            {operator.badge_number && <span className="font-mono">#{operator.badge_number}</span>}
          </div>
          <SpecialtyBadges specialties={operator.specialties} />
          {isOnCall && (
            <span className="inline-flex items-center gap-0.5 text-[9px] text-warning font-medium px-1.5 py-0.5 bg-warning/10 rounded mt-1">
              <Phone className="w-2 h-2" /> En appel
            </span>
          )}
          {!disabled && operator.last_seen_at && (
            <div className="flex items-center gap-0.5 text-[9px] text-muted-foreground mt-1">
              <Clock className="w-2.5 h-2.5" /> {timeSince(operator.last_seen_at)}
            </div>
          )}
        </div>
      </div>
      {!disabled && (
        <div className="flex items-center gap-2 mt-3 pt-3 border-t border-border">
          <button onClick={() => onCall?.(operator.id, operator.full_name, "audio")} className="flex-1 flex items-center justify-center gap-1.5 py-1.5 text-xs text-success hover:bg-success/10 rounded transition-colors border border-success/20">
            <Phone className="w-3.5 h-3.5" /> Audio
          </button>
          <button onClick={() => onCall?.(operator.id, operator.full_name, "video")} className="flex-1 flex items-center justify-center gap-1.5 py-1.5 text-xs text-primary hover:bg-primary/10 rounded transition-colors border border-primary/20">
            <Video className="w-3.5 h-3.5" /> Vidéo
          </button>
          {activeCallId && onTransfer && (
            <button onClick={() => onTransfer(operator.id, operator.full_name)} className="flex items-center justify-center gap-1 py-1.5 px-2 text-xs text-warning hover:bg-warning/10 rounded transition-colors border border-warning/20" title="Transférer l'appel">
              <PhoneForwarded className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function OperatorRow({ operator, activeCallId, onCall, onTransfer, timeSince, disabled }: { operator: Operator; activeCallId?: string | null; onCall?: (id: string, name: string, type: "audio" | "video") => void; onTransfer?: (id: string, name: string) => void; timeSince: (d: string | null) => string; disabled?: boolean; }) {
  const isOnCall = operator.is_on_call;
  return (
    <div className={cn("flex items-center gap-3 px-3 py-2.5 rounded transition-colors", disabled ? "opacity-50" : "hover:bg-accent/50")}>
      <div className="relative">
        <div className="w-8 h-8 bg-accent flex items-center justify-center rounded-full">
          {operator.avatar_url ? <img src={operator.avatar_url} alt="" className="w-full h-full object-cover rounded-full" /> : <User className="w-4 h-4 text-muted-foreground" />}
        </div>
        <span className={cn("absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 border-card", operator.status === "online" ? "bg-success" : "bg-muted-foreground/40")} />
      </div>
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-1.5">
          <span className="text-xs font-medium text-foreground truncate">{operator.full_name}</span>
          {isOnCall && (
            <span className="flex items-center gap-0.5 text-[8px] text-warning font-medium px-1 py-0.5 bg-warning/10 rounded">
              <Phone className="w-2 h-2" /> En appel
            </span>
          )}
        </div>
        <div className="flex items-center gap-2 text-[9px] text-muted-foreground">
          <span className="capitalize">{operator.role}</span>
          {operator.badge_number && <span className="font-mono">#{operator.badge_number}</span>}
        </div>
        <SpecialtyBadges specialties={operator.specialties} />
      </div>
      {!disabled && (
        <div className="flex items-center gap-1">
          {activeCallId && onTransfer && (
            <button onClick={() => onTransfer(operator.id, operator.full_name)} className="p-1.5 text-warning hover:bg-warning/10 rounded transition-colors" title="Transférer">
              <PhoneForwarded className="w-3.5 h-3.5" />
            </button>
          )}
          <button onClick={() => onCall?.(operator.id, operator.full_name, "audio")} className="p-1.5 text-success hover:bg-success/10 rounded transition-colors" title="Appel audio">
            <Phone className="w-3.5 h-3.5" />
          </button>
          <button onClick={() => onCall?.(operator.id, operator.full_name, "video")} className="p-1.5 text-primary hover:bg-primary/10 rounded transition-colors" title="Appel vidéo">
            <Video className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
