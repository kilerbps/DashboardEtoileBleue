/**
 * CitizenDBModule — Répertoire Population connecté à Supabase
 * Affiche profils, infos médicales, contacts d'urgence et historique d'incidents
 */

import { useState } from "react";
import { Search, User, AlertTriangle, Ban, Shield, ChevronRight, Phone, PhoneOutgoing, Heart, Pill, FileText, Clock } from "lucide-react";
import { InfoTip } from "@/components/ui/info-tip";
import { cn } from "@/lib/utils";
import { ResizablePanelGroup, ResizablePanel, ResizableHandle } from "@/components/ui/resizable";
import { useCitizens, useCitizenIncidents, type DBCitizen } from "@/hooks/useSupabaseData";

interface CitizenDBModuleProps {
  onCallCitizen?: (phone: string, name: string, authUserId?: string) => void;
}

export function CitizenDBModule({ onCallCitizen }: CitizenDBModuleProps) {
  const { data: citizens = [] } = useCitizens();
  const [search, setSearch] = useState("");
  const [selectedCitizen, setSelectedCitizen] = useState<DBCitizen | null>(null);
  const [showBlacklisted, setShowBlacklisted] = useState(false);
  const [showOnlineOnly, setShowOnlineOnly] = useState(false);

  const { data: citizenIncidents = [] } = useCitizenIncidents(selectedCitizen?.auth_user_id || null);

  const isBlacklisted = (c: DBCitizen) => (c.notes || "").includes("BLACKLIST");

  const filtered = citizens.filter(c => {
    const matchSearch = c.full_name.toLowerCase().includes(search.toLowerCase()) || (c.phone || "").includes(search);
    const matchBlacklist = showBlacklisted ? isBlacklisted(c) : !isBlacklisted(c);
    const matchOnline = showOnlineOnly ? c.status === "online" : true;
    return matchSearch && matchBlacklist && matchOnline;
  });

  const onlineCount = citizens.filter(c => c.status === "online" && !isBlacklisted(c)).length;

  const statusLabels: Record<string, string> = {
    new: "Nouveau", dispatched: "Assigné", in_progress: "En cours", resolved: "Résolu", archived: "Archivé",
    pending: "En attente", en_route: "En route", arrived: "Arrivé", investigating: "Investigation", ended: "Terminé",
  };
  const statusColors: Record<string, string> = {
    new: "text-critical", dispatched: "text-primary", in_progress: "text-warning", resolved: "text-success", archived: "text-muted-foreground",
    pending: "text-warning", en_route: "text-primary", arrived: "text-success", investigating: "text-warning", ended: "text-muted-foreground",
  };

  return (
    <div className="h-full">
      <ResizablePanelGroup direction="horizontal">
        <ResizablePanel defaultSize={55} minSize={35}>
          <div className="h-full flex flex-col">
            <div className="p-3 border-b border-border flex items-center justify-between flex-shrink-0">
              <div>
                <div className="flex items-center gap-1.5">
                  <h2 className="text-xs font-semibold text-foreground">Répertoire Population</h2>
                  <InfoTip content="Répertoire des personnes ayant sollicité le service d'urgence. Données provenant de la base de données en temps réel." side="bottom" />
                </div>
                <p className="text-[9px] text-muted-foreground mt-0.5">{citizens.length} profils</p>
              </div>
              <div className="flex items-center gap-1.5">
                <button onClick={() => { setShowBlacklisted(false); setShowOnlineOnly(false); }}
                  className={cn("px-2 py-0.5 text-[9px] font-medium transition-colors",
                    !showBlacklisted && !showOnlineOnly ? "bg-primary/10 text-primary" : "text-muted-foreground hover:text-foreground"
                  )}>Actifs</button>
                <button onClick={() => { setShowOnlineOnly(true); setShowBlacklisted(false); }}
                  className={cn("px-2 py-0.5 text-[9px] font-medium transition-colors flex items-center gap-0.5",
                    showOnlineOnly ? "bg-success/10 text-success" : "text-muted-foreground hover:text-foreground"
                  )}>
                  <span className="w-1.5 h-1.5 bg-success rounded-full" /> En ligne ({onlineCount})
                </button>
                <button onClick={() => { setShowBlacklisted(true); setShowOnlineOnly(false); }}
                  className={cn("px-2 py-0.5 text-[9px] font-medium transition-colors flex items-center gap-0.5",
                    showBlacklisted ? "bg-critical/10 text-critical" : "text-muted-foreground hover:text-foreground"
                  )}><Ban className="w-2.5 h-2.5" /> Blacklist</button>
              </div>
            </div>

            <div className="px-3 py-1.5 border-b border-border flex-shrink-0">
              <div className="relative">
                <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-3 h-3 text-muted-foreground" />
                <input type="text" placeholder="Rechercher par nom ou téléphone..." value={search} onChange={e => setSearch(e.target.value)}
                  className="w-full pl-7 pr-3 py-1 text-[11px] bg-muted border-none text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary" />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto">
              {filtered.map(citizen => (
                <button key={citizen.id}
                  onClick={() => setSelectedCitizen(citizen)}
                  className={cn("w-full flex items-center gap-2.5 px-3 py-2.5 border-b border-border/50 hover:bg-accent/30 transition-colors text-left",
                    selectedCitizen?.id === citizen.id && "bg-accent/50"
                  )}>
                  <div className={cn("w-7 h-7 flex items-center justify-center flex-shrink-0",
                    isBlacklisted(citizen) ? "bg-critical/10" : "bg-accent"
                  )}>
                    {isBlacklisted(citizen) ? <Ban className="w-3.5 h-3.5 text-critical" /> : <User className="w-3.5 h-3.5 text-foreground" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-[10px] font-medium text-foreground">{citizen.full_name}</div>
                    <div className="text-[9px] text-muted-foreground">{citizen.phone || "—"}</div>
                  </div>
                  <div className="flex items-center gap-1.5 flex-shrink-0">
                    {citizen.status === "online" && <span className="w-1.5 h-1.5 bg-success rounded-full flex-shrink-0" title="En ligne" />}
                    {citizen.blood_type && <span className="text-[8px] px-1 py-0.5 bg-critical/10 text-critical font-mono font-bold">{citizen.blood_type}</span>}
                    <span className="text-[9px] text-muted-foreground">{citizen.call_count || 0} appels</span>
                    <ChevronRight className="w-2.5 h-2.5 text-muted-foreground" />
                  </div>
                </button>
              ))}
            </div>
          </div>
        </ResizablePanel>

        <ResizableHandle withHandle />

        <ResizablePanel defaultSize={45} minSize={25}>
          <div className="h-full bg-card flex flex-col">
            {selectedCitizen ? (
              <div className="flex-1 overflow-y-auto p-3 space-y-3">
                {/* Header */}
                <div className="text-center pb-2 border-b border-border">
                  <div className={cn("w-12 h-12 mx-auto mb-1.5 flex items-center justify-center",
                    isBlacklisted(selectedCitizen) ? "bg-critical/10" : "bg-accent"
                  )}>
                    <User className="w-5 h-5 text-foreground" />
                  </div>
                  <div className="text-xs font-semibold text-foreground">{selectedCitizen.full_name}</div>
                  <div className="text-[9px] text-muted-foreground font-mono">{selectedCitizen.id_number || selectedCitizen.id.slice(0, 8)}</div>
                </div>

                {/* Informations générales */}
                <div>
                  <div className="text-[9px] uppercase tracking-wider text-muted-foreground font-semibold mb-1.5">Informations</div>
                  <div className="space-y-1 text-xs">
                    <div className="flex justify-between"><span className="text-muted-foreground">Tél</span><span className="text-foreground font-mono">{selectedCitizen.phone || "—"}</span></div>
                    <div className="flex justify-between"><span className="text-muted-foreground">Email</span><span className="text-foreground">{selectedCitizen.email || "—"}</span></div>
                    <div className="flex justify-between"><span className="text-muted-foreground">Adresse</span><span className="text-foreground">{selectedCitizen.address || "—"}</span></div>
                    <div className="flex justify-between"><span className="text-muted-foreground">Appels</span><span className="text-foreground">{selectedCitizen.call_count || 0}</span></div>
                    {selectedCitizen.date_of_birth && (
                      <div className="flex justify-between"><span className="text-muted-foreground">Naissance</span><span className="text-foreground">{new Date(selectedCitizen.date_of_birth).toLocaleDateString("fr-FR")}</span></div>
                    )}
                  </div>
                </div>

                {/* Informations médicales */}
                <div>
                  <div className="flex items-center gap-1 text-[9px] uppercase tracking-wider text-muted-foreground font-semibold mb-1.5">
                    <Heart className="w-3 h-3" /> Données médicales
                  </div>
                  <div className="space-y-1.5">
                    <div className="flex justify-between text-xs">
                      <span className="text-muted-foreground">Groupe sanguin</span>
                      <span className={cn("font-mono font-bold", selectedCitizen.blood_type ? "text-critical" : "text-muted-foreground")}>{selectedCitizen.blood_type || "—"}</span>
                    </div>
                    {selectedCitizen.allergies && selectedCitizen.allergies.length > 0 && (
                      <div>
                        <div className="text-[9px] text-muted-foreground mb-0.5">Allergies</div>
                        <div className="flex flex-wrap gap-1">
                          {selectedCitizen.allergies.map((a, i) => (
                            <span key={i} className="text-[8px] px-1.5 py-0.5 bg-warning/10 text-warning font-medium">{a}</span>
                          ))}
                        </div>
                      </div>
                    )}
                    {selectedCitizen.medical_history && selectedCitizen.medical_history.length > 0 && (
                      <div>
                        <div className="text-[9px] text-muted-foreground mb-0.5">Antécédents</div>
                        <div className="flex flex-wrap gap-1">
                          {selectedCitizen.medical_history.map((h, i) => (
                            <span key={i} className="text-[8px] px-1.5 py-0.5 bg-muted text-foreground">{h}</span>
                          ))}
                        </div>
                      </div>
                    )}
                    {selectedCitizen.medications && selectedCitizen.medications.length > 0 && (
                      <div>
                        <div className="flex items-center gap-1 text-[9px] text-muted-foreground mb-0.5"><Pill className="w-2.5 h-2.5" /> Médicaments</div>
                        <div className="flex flex-wrap gap-1">
                          {selectedCitizen.medications.map((m, i) => (
                            <span key={i} className="text-[8px] px-1.5 py-0.5 bg-primary/10 text-primary font-medium">{m}</span>
                          ))}
                        </div>
                      </div>
                    )}
                    {!selectedCitizen.blood_type && (!selectedCitizen.allergies || selectedCitizen.allergies.length === 0) && (!selectedCitizen.medical_history || selectedCitizen.medical_history.length === 0) && (!selectedCitizen.medications || selectedCitizen.medications.length === 0) && (
                      <p className="text-[9px] text-muted-foreground italic">Aucune donnée médicale renseignée</p>
                    )}
                  </div>
                </div>

                {/* Contact d'urgence */}
                {(selectedCitizen.emergency_contact_name || selectedCitizen.emergency_contact_phone) && (
                  <div>
                    <div className="flex items-center gap-1 text-[9px] uppercase tracking-wider text-muted-foreground font-semibold mb-1.5">
                      <AlertTriangle className="w-3 h-3" /> Contact d'urgence
                    </div>
                    <div className="space-y-1 text-xs bg-warning/5 border border-warning/20 p-2">
                      <div className="flex justify-between"><span className="text-muted-foreground">Nom</span><span className="text-foreground font-medium">{selectedCitizen.emergency_contact_name || "—"}</span></div>
                      <div className="flex justify-between"><span className="text-muted-foreground">Tél</span><span className="text-foreground font-mono">{selectedCitizen.emergency_contact_phone || "—"}</span></div>
                    </div>
                  </div>
                )}

                {/* Historique d'incidents */}
                <div>
                  <div className="flex items-center gap-1 text-[9px] uppercase tracking-wider text-muted-foreground font-semibold mb-1.5">
                    <FileText className="w-3 h-3" /> Historique d'incidents ({citizenIncidents.length})
                  </div>
                  {citizenIncidents.length > 0 ? (
                    <div className="space-y-1">
                      {citizenIncidents.map(inc => (
                        <div key={inc.id} className="flex items-center gap-2 px-2 py-1.5 bg-muted/50 border border-border/50">
                          <div className="flex-1 min-w-0">
                            <div className="text-[10px] font-medium text-foreground truncate">{inc.reference} — {inc.type}</div>
                            <div className="flex items-center gap-2 text-[9px] text-muted-foreground">
                              <Clock className="w-2.5 h-2.5" />
                              {new Date(inc.created_at).toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", year: "2-digit" })}
                            </div>
                          </div>
                          <span className={cn("text-[8px] font-medium px-1.5 py-0.5", statusColors[inc.status] || "text-muted-foreground")}>
                            {statusLabels[inc.status] || inc.status}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-[9px] text-muted-foreground italic">Aucun incident enregistré</p>
                  )}
                </div>

                {/* Notes */}
                {selectedCitizen.notes && (
                  <div>
                    <div className="text-[9px] uppercase tracking-wider text-muted-foreground font-semibold mb-1.5">Notes</div>
                    <p className="text-[9px] text-muted-foreground">{selectedCitizen.notes}</p>
                  </div>
                )}

                {/* Actions */}
                {!isBlacklisted(selectedCitizen) && onCallCitizen && selectedCitizen.phone && (
                  <button
                    onClick={() => onCallCitizen(selectedCitizen.phone!, selectedCitizen.full_name, selectedCitizen.auth_user_id || undefined)}
                    className="w-full flex items-center justify-center gap-1.5 px-3 py-2 bg-success text-foreground text-[10px] font-semibold hover:bg-success/90 transition-colors"
                  >
                    <PhoneOutgoing className="w-3.5 h-3.5" /> Appeler {selectedCitizen.full_name.split(" ")[0]}
                  </button>
                )}

                {!isBlacklisted(selectedCitizen) && selectedCitizen.phone && (
                  <a href={`tel:${(selectedCitizen.phone || "").replace(/\s/g, "")}`}
                    className="w-full flex items-center justify-center gap-1.5 px-3 py-1.5 bg-primary/10 text-primary text-[10px] font-medium hover:bg-primary/20 transition-colors">
                    <Phone className="w-3 h-3" /> Appel téléphonique direct
                  </a>
                )}
              </div>
            ) : (
              <div className="flex-1 flex items-center justify-center p-6 text-center">
                <div>
                  <User className="w-8 h-8 text-muted-foreground/30 mx-auto mb-3" />
                  <p className="text-[10px] text-muted-foreground">Sélectionnez un citoyen</p>
                </div>
              </div>
            )}
          </div>
        </ResizablePanel>
      </ResizablePanelGroup>
    </div>
  );
}
