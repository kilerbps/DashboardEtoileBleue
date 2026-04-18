/**
 * CitizenNotificationsModule — Envoi de notifications aux citoyens
 * Formulaire, templates rapides, historique
 */

import { useState, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Bell, Send, Loader2, Users, User, AlertTriangle, Info, BookOpen, Settings } from "lucide-react";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

interface Notification {
  id: string;
  user_id: string;
  title: string;
  message: string;
  type: string;
  is_read: boolean;
  created_at: string;
}

const typeOptions = [
  { value: "info", label: "Information", icon: Info, color: "text-primary" },
  { value: "alert", label: "Alerte", icon: AlertTriangle, color: "text-warning" },
  { value: "system", label: "Système", icon: Settings, color: "text-muted-foreground" },
  { value: "course", label: "Formation", icon: BookOpen, color: "text-success" },
];

const templates = [
  { title: "Mise à jour système", message: "Une mise à jour importante du système est disponible. Veuillez mettre à jour votre application pour bénéficier des dernières améliorations.", type: "system" },
  { title: "Alerte sanitaire", message: "Une alerte sanitaire a été émise dans votre zone. Veuillez consulter les recommandations de sécurité et suivre les consignes des autorités.", type: "alert" },
  { title: "Nouvelle formation disponible", message: "Un nouveau module de formation aux premiers secours est disponible dans l'application. Accédez-y depuis votre espace personnel.", type: "course" },
];

export function CitizenNotificationsModule() {
  const [title, setTitle] = useState("");
  const [message, setMessage] = useState("");
  const [type, setType] = useState("info");
  const [target, setTarget] = useState<"all" | "specific">("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCitizen, setSelectedCitizen] = useState<{ id: string; auth_user_id: string; name: string } | null>(null);
  const [citizens, setCitizens] = useState<{ id: string; auth_user_id: string; first_name: string; last_name: string; phone: string | null }[]>([]);
  const [sending, setSending] = useState(false);
  const [history, setHistory] = useState<Notification[]>([]);
  const [historyLoading, setHistoryLoading] = useState(true);

  // Load citizens for search
  useEffect(() => {
    if (target !== "specific") return;
    supabase.from("users_directory").select("id, auth_user_id, first_name, last_name, phone")
      .eq("role", "citoyen").order("first_name").limit(200)
      .then(({ data }) => setCitizens(data || []));
  }, [target]);

  // Load history
  useEffect(() => {
    setHistoryLoading(true);
    supabase.from("notifications").select("*").order("created_at", { ascending: false }).limit(50)
      .then(({ data }) => { setHistory((data as Notification[]) || []); setHistoryLoading(false); });
  }, []);

  const filteredCitizens = citizens.filter(c => {
    const q = searchQuery.toLowerCase();
    return `${c.first_name} ${c.last_name}`.toLowerCase().includes(q) || (c.phone || "").includes(q);
  }).slice(0, 10);

  const handleApplyTemplate = (tpl: typeof templates[0]) => {
    setTitle(tpl.title);
    setMessage(tpl.message);
    setType(tpl.type);
  };

  const handleSend = async () => {
    if (!title.trim() || !message.trim()) {
      toast.error("Titre et message requis");
      return;
    }
    setSending(true);

    try {
      if (target === "specific") {
        if (!selectedCitizen?.auth_user_id) {
          toast.error("Sélectionnez un citoyen");
          setSending(false);
          return;
        }
        await supabase.from("notifications").insert({
          user_id: selectedCitizen.auth_user_id,
          title, message, type,
        });
        toast.success(`Notification envoyée à ${selectedCitizen.name}`);
      } else {
        // All citizens with auth_user_id
        const { data: allCitizens } = await supabase.from("users_directory")
          .select("auth_user_id").eq("role", "citoyen").not("auth_user_id", "is", null);

        if (allCitizens && allCitizens.length > 0) {
          const rows = allCitizens.map(c => ({
            user_id: c.auth_user_id!,
            title, message, type,
          }));
          // Batch insert (max ~500 at a time)
          for (let i = 0; i < rows.length; i += 500) {
            await supabase.from("notifications").insert(rows.slice(i, i + 500));
          }
          toast.success(`Notification envoyée à ${allCitizens.length} citoyens`);
        } else {
          toast.warning("Aucun citoyen trouvé");
        }
      }

      // Refresh history
      const { data: newHistory } = await supabase.from("notifications").select("*").order("created_at", { ascending: false }).limit(50);
      setHistory((newHistory as Notification[]) || []);
      setTitle(""); setMessage(""); setType("info");
      setSelectedCitizen(null); setSearchQuery("");
    } catch (err) {
      toast.error("Erreur lors de l'envoi");
    }
    setSending(false);
  };

  return (
    <div className="h-full flex">
      {/* Form */}
      <div className="w-96 border-r border-border flex flex-col flex-shrink-0">
        <div className="p-3 border-b border-border">
          <div className="flex items-center gap-1.5">
            <Bell className="w-4 h-4 text-primary" />
            <h2 className="text-xs font-semibold text-foreground">Notifications Citoyens</h2>
          </div>
          <p className="text-[9px] text-muted-foreground mt-0.5">Envoyer des notifications aux utilisateurs de l'application mobile</p>
        </div>

        {/* Templates rapides */}
        <div className="p-3 border-b border-border">
          <div className="text-[9px] uppercase tracking-wider text-muted-foreground font-semibold mb-1.5">Templates Rapides</div>
          <div className="flex gap-1.5">
            {templates.map((tpl, i) => (
              <button key={i} onClick={() => handleApplyTemplate(tpl)}
                className="flex-1 text-[9px] px-2 py-1.5 bg-accent text-foreground hover:bg-accent/80 transition-colors border border-border text-center">
                {tpl.title.split(" ").slice(0, 2).join(" ")}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-3 space-y-3">
          {/* Titre */}
          <div>
            <label className="text-[9px] text-muted-foreground mb-0.5 block">Titre</label>
            <input value={title} onChange={e => setTitle(e.target.value)}
              placeholder="Titre de la notification..."
              className="w-full px-2.5 py-1.5 bg-muted text-[10px] text-foreground border border-border placeholder:text-muted-foreground/50 focus:outline-none focus:ring-1 focus:ring-primary" />
          </div>

          {/* Message */}
          <div>
            <label className="text-[9px] text-muted-foreground mb-0.5 block">Message</label>
            <textarea value={message} onChange={e => setMessage(e.target.value)}
              placeholder="Contenu de la notification..."
              rows={3}
              className="w-full px-2.5 py-1.5 bg-muted text-[10px] text-foreground border border-border placeholder:text-muted-foreground/50 focus:outline-none focus:ring-1 focus:ring-primary resize-none" />
          </div>

          {/* Type */}
          <div>
            <label className="text-[9px] text-muted-foreground mb-0.5 block">Type</label>
            <div className="grid grid-cols-4 gap-1">
              {typeOptions.map(opt => {
                const Icon = opt.icon;
                return (
                  <button key={opt.value} onClick={() => setType(opt.value)}
                    className={cn("flex flex-col items-center gap-0.5 px-2 py-1.5 text-[9px] border transition-colors",
                      type === opt.value ? "border-primary/30 bg-primary/10 text-primary" : "border-border text-muted-foreground hover:text-foreground"
                    )}>
                    <Icon className="w-3 h-3" />
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Destinataire */}
          <div>
            <label className="text-[9px] text-muted-foreground mb-0.5 block">Destinataire</label>
            <div className="flex gap-1.5">
              <button onClick={() => setTarget("all")}
                className={cn("flex-1 flex items-center justify-center gap-1 px-2 py-1.5 text-[9px] border transition-colors",
                  target === "all" ? "border-primary/30 bg-primary/10 text-primary font-semibold" : "border-border text-muted-foreground hover:text-foreground"
                )}>
                <Users className="w-3 h-3" /> Tous les citoyens
              </button>
              <button onClick={() => setTarget("specific")}
                className={cn("flex-1 flex items-center justify-center gap-1 px-2 py-1.5 text-[9px] border transition-colors",
                  target === "specific" ? "border-primary/30 bg-primary/10 text-primary font-semibold" : "border-border text-muted-foreground hover:text-foreground"
                )}>
                <User className="w-3 h-3" /> Citoyen spécifique
              </button>
            </div>

            {target === "specific" && (
              <div className="mt-2">
                <input value={searchQuery} onChange={e => setSearchQuery(e.target.value)}
                  placeholder="Rechercher par nom ou téléphone..."
                  className="w-full px-2.5 py-1.5 bg-muted text-[10px] text-foreground border border-border placeholder:text-muted-foreground/50 focus:outline-none focus:ring-1 focus:ring-primary" />
                {searchQuery && filteredCitizens.length > 0 && (
                  <div className="mt-1 border border-border max-h-32 overflow-y-auto bg-card">
                    {filteredCitizens.map(c => (
                      <button key={c.id} onClick={() => {
                        setSelectedCitizen({ id: c.id, auth_user_id: c.auth_user_id, name: `${c.first_name} ${c.last_name}` });
                        setSearchQuery("");
                      }}
                        className={cn("w-full text-left px-2.5 py-1.5 text-[10px] hover:bg-accent transition-colors",
                          selectedCitizen?.id === c.id ? "bg-accent text-primary" : "text-foreground"
                        )}>
                        {c.first_name} {c.last_name} {c.phone && `· ${c.phone}`}
                      </button>
                    ))}
                  </div>
                )}
                {selectedCitizen && (
                  <div className="mt-1.5 flex items-center gap-1.5 text-[9px] bg-primary/10 text-primary px-2 py-1">
                    <User className="w-2.5 h-2.5" />
                    <span className="font-medium">{selectedCitizen.name}</span>
                    <button onClick={() => setSelectedCitizen(null)} className="ml-auto text-primary/60 hover:text-primary">✕</button>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Send button */}
          <button onClick={handleSend} disabled={sending || !title.trim() || !message.trim()}
            className={cn("w-full flex items-center justify-center gap-1.5 px-3 py-2 text-[10px] font-semibold transition-colors",
              !sending && title.trim() && message.trim()
                ? "bg-primary text-primary-foreground hover:bg-primary/90"
                : "bg-muted text-muted-foreground cursor-not-allowed"
            )}>
            {sending ? <Loader2 className="w-3 h-3 animate-spin" /> : <Send className="w-3 h-3" />}
            {sending ? "Envoi en cours..." : "Envoyer la notification"}
          </button>
        </div>
      </div>

      {/* History */}
      <div className="flex-1 flex flex-col min-w-0">
        <div className="p-3 border-b border-border">
          <div className="text-[9px] uppercase tracking-wider text-muted-foreground font-semibold">
            Historique des notifications ({history.length})
          </div>
        </div>
        <div className="flex-1 overflow-y-auto p-2.5">
          {historyLoading ? (
            <div className="flex items-center justify-center py-8">
              <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />
            </div>
          ) : history.length === 0 ? (
            <div className="flex items-center justify-center py-8 text-center">
              <div>
                <Bell className="w-6 h-6 text-muted-foreground/20 mx-auto mb-2" />
                <p className="text-[10px] text-muted-foreground">Aucune notification envoyée</p>
              </div>
            </div>
          ) : (
            <div className="space-y-1.5">
              {history.map(n => {
                const typeOpt = typeOptions.find(t => t.value === n.type);
                const Icon = typeOpt?.icon || Info;
                return (
                  <div key={n.id} className="border border-border p-2.5">
                    <div className="flex items-center justify-between mb-1">
                      <div className="flex items-center gap-1.5">
                        <Icon className={cn("w-3 h-3", typeOpt?.color || "text-muted-foreground")} />
                        <span className="text-[10px] font-medium text-foreground">{n.title}</span>
                      </div>
                      <span className="text-[9px] text-muted-foreground">
                        {new Date(n.created_at).toLocaleDateString("fr-CD", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}
                      </span>
                    </div>
                    <div className="text-[9px] text-muted-foreground truncate">{n.message}</div>
                    <div className="flex items-center gap-2 mt-1 text-[8px]">
                      <span className={cn("px-1 py-0.5 border", typeOpt ? "border-border" : "border-border")}>{typeOpt?.label || n.type}</span>
                      <span className="text-muted-foreground font-mono">{n.user_id.slice(0, 8)}...</span>
                      {n.is_read && <span className="text-success">Lu</span>}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
