/**
 * SignalementsModule — Gestion des Signalements & Plaintes Citoyens + Signalements Terrain
 * Connecté à Supabase (signalements, signalement_notes, signalement_media, field_reports)
 */

import { useState, useMemo, useRef, useEffect, useCallback } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import {
  Search, Filter, Download, FileText, Eye, Image, Video, Mic,
  MapPin, Calendar, AlertTriangle, ChevronRight, X, Clock,
  ChevronDown, BarChart3, Building2, User, Phone, MessageSquare,
  CheckCircle, XCircle, Loader2, ExternalLink, Play, Pause,
  ShieldAlert, UserCheck, Save, Wrench, Truck, PackageX, Shield,
  Construction, HelpCircle, Link2,
} from "lucide-react";
import { InfoTip } from "@/components/ui/info-tip";
import { cn } from "@/lib/utils";
import { CopyableCoordinates } from "./CopyableCoordinates";
import { ResizablePanelGroup, ResizablePanel, ResizableHandle } from "@/components/ui/resizable";
import {
  useSignalements, useSignalementNotes, useSignalementMedia,
  useUpdateSignalement, useCreateSignalementNote,
  useFieldReports, useUpdateFieldReport,
  type DBSignalement, type DBSignalementNote, type DBFieldReport,
} from "@/hooks/useSupabaseData";
import { useAuth } from "@/contexts/AuthContext";

// ─── Labels ────────────────────────────────────────────────────────────────

export type SignalementCategory =
  | "corruption" | "detournement_medicaments" | "maltraitance"
  | "surfacturation" | "personnel_fantome" | "medicaments_perimes"
  | "faux_diplomes" | "insalubrite" | "violence_harcelement"
  | "discrimination" | "negligence_medicale" | "trafic_organes"
  | "racket_urgences" | "detournement_aide" | "absence_injustifiee"
  | "conditions_travail" | "protocoles_sanitaires" | "falsification_certificats"
  | "rupture_stock" | "exploitation_stagiaires" | "abus_sexuels"
  | "obstruction_enquetes";

export type SignalementStatus = "nouveau" | "en_cours" | "enquete" | "resolu" | "classe" | "transfere";
export type SignalementPriority = "critique" | "haute" | "moyenne" | "basse";

const categoryLabels: Record<string, string> = {
  corruption: "Corruption & Extorsion",
  detournement_medicaments: "Détournement de médicaments",
  maltraitance: "Maltraitance de patients",
  surfacturation: "Surfacturation / Frais illicites",
  personnel_fantome: "Personnel fantôme",
  medicaments_perimes: "Vente de médicaments périmés",
  faux_diplomes: "Faux diplômes / Exercice illégal",
  insalubrite: "Insalubrité / Manquement hygiène",
  violence_harcelement: "Violence & Harcèlement",
  discrimination: "Discrimination",
  negligence_medicale: "Négligence médicale",
  trafic_organes: "Trafic de sang / organes",
  racket_urgences: "Racket aux urgences",
  detournement_aide: "Détournement d'aide humanitaire",
  absence_injustifiee: "Absence injustifiée du personnel",
  conditions_travail: "Conditions de travail inhumaines",
  protocoles_sanitaires: "Non-respect protocoles sanitaires",
  falsification_certificats: "Falsification de certificats",
  rupture_stock: "Rupture volontaire de stock",
  exploitation_stagiaires: "Exploitation de stagiaires",
  abus_sexuels: "Abus sexuels en milieu hospitalier",
  obstruction_enquetes: "Obstruction aux enquêtes",
};

const statusLabels: Record<string, string> = {
  nouveau: "Nouveau", en_cours: "En cours", enquete: "En enquête",
  resolu: "Résolu", classe: "Classé", transfere: "Transféré",
};

const statusColors: Record<string, string> = {
  nouveau: "text-critical", en_cours: "text-warning", enquete: "text-primary",
  resolu: "text-success", classe: "text-muted-foreground", transfere: "text-primary",
};

const statusBg: Record<string, string> = {
  nouveau: "bg-critical/10 border-critical/20", en_cours: "bg-warning/10 border-warning/20",
  enquete: "bg-primary/10 border-primary/20", resolu: "bg-success/10 border-success/20",
  classe: "bg-muted border-border", transfere: "bg-primary/10 border-primary/20",
};

const priorityLabels: Record<string, string> = {
  critique: "Critique", haute: "Haute", moyenne: "Moyenne", basse: "Basse",
};

const priorityColors: Record<string, string> = {
  critique: "text-critical", haute: "text-warning", moyenne: "text-primary", basse: "text-muted-foreground",
};

const allowedTransitions: Record<string, string[]> = {
  nouveau: ["en_cours"],
  en_cours: ["enquete", "classe", "transfere"],
  enquete: ["resolu", "classe", "transfere"],
  resolu: [],
  classe: [],
  transfere: [],
};

const provinces = [
  "Kinshasa", "Kongo-Central", "Kwango", "Kwilu", "Mai-Ndombe",
  "Équateur", "Mongala", "Nord-Ubangi", "Sud-Ubangi", "Tshuapa",
  "Tshopo", "Bas-Uélé", "Haut-Uélé", "Ituri", "Nord-Kivu",
  "Sud-Kivu", "Maniema", "Haut-Katanga", "Haut-Lomami", "Lualaba",
  "Tanganika", "Kasaï", "Kasaï-Central", "Kasaï-Oriental", "Lomami", "Sankuru",
];

// ─── Field Report Labels ───────────────────────────────────────────────────

const fieldCategoryLabels: Record<string, string> = {
  panne_vehicule: "Panne véhicule",
  materiel_defaillant: "Matériel défaillant",
  rupture_stock: "Rupture de stock",
  incident_securite: "Incident de sécurité",
  infrastructure: "Problème infrastructure/route",
  autre: "Autre signalement",
};

const fieldCategoryIcons: Record<string, React.ElementType> = {
  panne_vehicule: Truck,
  materiel_defaillant: Wrench,
  rupture_stock: PackageX,
  incident_securite: Shield,
  infrastructure: Construction,
  autre: HelpCircle,
};

const fieldSeverityLabels: Record<string, string> = {
  low: "Faible", medium: "Moyen", high: "Élevé", critical: "Critique",
};

const fieldSeverityColors: Record<string, string> = {
  low: "text-muted-foreground", medium: "text-primary", high: "text-warning", critical: "text-critical",
};

const fieldStatusLabels: Record<string, string> = {
  new: "Nouveau", acknowledged: "Pris en compte", in_progress: "En traitement", resolved: "Résolu",
};

const fieldStatusColors: Record<string, string> = {
  new: "text-critical", acknowledged: "text-warning", in_progress: "text-primary", resolved: "text-success",
};

const fieldStatusBg: Record<string, string> = {
  new: "bg-critical/10 border-critical/20", acknowledged: "bg-warning/10 border-warning/20",
  in_progress: "bg-primary/10 border-primary/20", resolved: "bg-success/10 border-success/20",
};

const fieldStatusTransitions: Record<string, string[]> = {
  new: ["acknowledged"],
  acknowledged: ["in_progress"],
  in_progress: ["resolved"],
  resolved: [],
};

type ViewMode = "list" | "stats";
type MainTab = "plaintes" | "terrain";

export function SignalementsModule() {
  const { data: signalements = [] } = useSignalements();
  const { data: fieldReports = [] } = useFieldReports();

  // Bulk resolve reporter names for list view
  const reporterUserIds = useMemo(() => [...new Set(fieldReports.map(r => r.user_id))], [fieldReports]);
  const { data: reporterNamesMap = {} } = useQuery({
    queryKey: ["field_report_reporters_bulk", reporterUserIds],
    queryFn: async () => {
      if (!reporterUserIds.length) return {};
      const { data } = await supabase
        .from("users_directory")
        .select("auth_user_id, first_name, last_name, role")
        .in("auth_user_id", reporterUserIds);
      const map: Record<string, { name: string; role: string }> = {};
      if (data) {
        for (const d of data) {
          if (d.auth_user_id) {
            map[d.auth_user_id] = {
              name: [d.first_name, d.last_name].filter(Boolean).join(" ").trim() || "—",
              role: d.role || "",
            };
          }
        }
      }
      return map;
    },
    enabled: reporterUserIds.length > 0,
  });
  const [mainTab, setMainTab] = useState<MainTab>("plaintes");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [filterCategory, setFilterCategory] = useState<string>("all");
  const [filterStatus, setFilterStatus] = useState<string>("all");
  const [filterProvince, setFilterProvince] = useState<string>("all");
  const [filterPriority, setFilterPriority] = useState<string>("all");
  const [filterFieldCategory, setFilterFieldCategory] = useState<string>("all");
  const [filterFieldSeverity, setFilterFieldSeverity] = useState<string>("all");
  const [filterFieldStatus, setFilterFieldStatus] = useState<string>("all");
  const [viewMode, setViewMode] = useState<ViewMode>("list");
  const [showCategoryDropdown, setShowCategoryDropdown] = useState(false);
  const [showProvinceDropdown, setShowProvinceDropdown] = useState(false);

  const selected = mainTab === "plaintes"
    ? signalements.find(s => s.id === selectedId) || null
    : null;
  const selectedFieldReport = mainTab === "terrain"
    ? fieldReports.find(r => r.id === selectedId) || null
    : null;

  useEffect(() => { setSelectedId(null); }, [mainTab]);

  const filtered = useMemo(() => signalements.filter(s => {
    const matchSearch = s.title.toLowerCase().includes(search.toLowerCase()) ||
      (s.description || "").toLowerCase().includes(search.toLowerCase()) ||
      s.reference.toLowerCase().includes(search.toLowerCase()) ||
      (s.structure_name || "").toLowerCase().includes(search.toLowerCase());
    const matchCategory = filterCategory === "all" || s.category === filterCategory;
    const matchStatus = filterStatus === "all" || s.status === filterStatus;
    const matchProvince = filterProvince === "all" || s.province === filterProvince;
    const matchPriority = filterPriority === "all" || s.priority === filterPriority;
    return matchSearch && matchCategory && matchStatus && matchProvince && matchPriority;
  }), [signalements, search, filterCategory, filterStatus, filterProvince, filterPriority]);

  const filteredFieldReports = useMemo(() => fieldReports.filter(r => {
    const matchSearch = r.description.toLowerCase().includes(search.toLowerCase()) ||
      r.category.toLowerCase().includes(search.toLowerCase());
    const matchCategory = filterFieldCategory === "all" || r.category === filterFieldCategory;
    const matchSeverity = filterFieldSeverity === "all" || r.severity === filterFieldSeverity;
    const matchStatus = filterFieldStatus === "all" || r.status === filterFieldStatus;
    return matchSearch && matchCategory && matchSeverity && matchStatus;
  }), [fieldReports, search, filterFieldCategory, filterFieldSeverity, filterFieldStatus]);

  const stats = useMemo(() => ({
    total: signalements.length,
    nouveau: signalements.filter(s => s.status === "nouveau").length,
    en_cours: signalements.filter(s => s.status === "en_cours" || s.status === "enquete").length,
    resolu: signalements.filter(s => s.status === "resolu").length,
    critique: signalements.filter(s => s.priority === "critique").length,
    anonymous: signalements.filter(s => s.is_anonymous).length,
    byCategory: Object.entries(categoryLabels).map(([key, label]) => ({
      key, label, count: signalements.filter(s => s.category === key).length,
    })).filter(c => c.count > 0).sort((a, b) => b.count - a.count),
    byProvince: provinces.map(p => ({
      province: p, count: signalements.filter(s => s.province === p).length,
    })).filter(p => p.count > 0).sort((a, b) => b.count - a.count),
  }), [signalements]);

  const fieldStats = useMemo(() => ({
    total: fieldReports.length,
    new: fieldReports.filter(r => r.status === "new").length,
    critical: fieldReports.filter(r => r.severity === "critical" || r.severity === "high").length,
    resolved: fieldReports.filter(r => r.status === "resolved").length,
    withDispatch: fieldReports.filter(r => r.dispatch_id).length,
  }), [fieldReports]);

  const handleExport = () => {
    if (mainTab === "plaintes") {
      const csvContent = [
        ["Ref", "Catégorie", "Titre", "Province", "Commune", "Priorité", "Statut", "Date", "Structure", "Enquêteur", "Anonyme"].join(","),
        ...filtered.map(s => [
          s.reference, categoryLabels[s.category] || s.category, `"${s.title}"`, s.province, s.commune || "",
          priorityLabels[s.priority] || s.priority, statusLabels[s.status] || s.status,
          new Date(s.created_at || "").toLocaleDateString("fr-FR"), s.structure_name || "",
          s.assigned_to || "", s.is_anonymous ? "Oui" : "Non",
        ].join(","))
      ].join("\n");
      downloadCSV(csvContent, "signalements");
    } else {
      const csvContent = [
        ["Catégorie", "Gravité", "Description", "Statut", "Dispatch ID", "Incident ID", "Date", "GPS"].join(","),
        ...filteredFieldReports.map(r => [
          fieldCategoryLabels[r.category] || r.category,
          fieldSeverityLabels[r.severity] || r.severity,
          `"${r.description.replace(/"/g, '""')}"`,
          fieldStatusLabels[r.status || "new"] || r.status,
          r.dispatch_id || "",
          r.incident_id || "",
          new Date(r.created_at || "").toLocaleDateString("fr-FR"),
          r.location_lat && r.location_lng ? `${r.location_lat},${r.location_lng}` : "",
        ].join(","))
      ].join("\n");
      downloadCSV(csvContent, "signalements_terrain");
    }
  };

  return (
    <div className="h-full flex flex-col">
      {/* Main tabs */}
      <div className="px-3 py-1.5 border-b border-border flex items-center gap-0 flex-shrink-0 bg-card">
        <button onClick={() => setMainTab("plaintes")}
          className={cn("px-3 py-1.5 text-[10px] uppercase tracking-wider font-semibold transition-colors border-b-2",
            mainTab === "plaintes" ? "text-primary border-primary" : "text-muted-foreground border-transparent hover:text-foreground"
          )}>
          <ShieldAlert className="w-3 h-3 inline mr-1" />
          Plaintes citoyennes ({signalements.length})
        </button>
        <button onClick={() => setMainTab("terrain")}
          className={cn("px-3 py-1.5 text-[10px] uppercase tracking-wider font-semibold transition-colors border-b-2",
            mainTab === "terrain" ? "text-primary border-primary" : "text-muted-foreground border-transparent hover:text-foreground"
          )}>
          <Wrench className="w-3 h-3 inline mr-1" />
          Signalements terrain ({fieldReports.length})
        </button>

        <div className="ml-auto flex items-center gap-1">
          {mainTab === "plaintes" && (
            <button onClick={() => setViewMode(viewMode === "list" ? "stats" : "list")}
              className="flex items-center gap-1 px-2 py-1 text-[9px] font-medium text-muted-foreground hover:text-foreground hover:bg-accent transition-colors uppercase tracking-wider">
              <BarChart3 className="w-3 h-3" /> {viewMode === "list" ? "Statistiques" : "Liste"}
            </button>
          )}
          <button onClick={handleExport}
            className="flex items-center gap-1 px-2 py-1 bg-primary text-primary-foreground text-[9px] font-semibold hover:bg-primary/90 transition-colors">
            <Download className="w-3 h-3" /> Exporter CSV
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      {mainTab === "plaintes" ? (
        <div className="px-3 py-2 border-b border-border flex items-center gap-4 flex-shrink-0 bg-card">
          <QuickStat label="Total" value={stats.total} icon={FileText} tip="Nombre total de signalements reçus." />
          <QuickStat label="Nouveaux" value={stats.nouveau} icon={AlertTriangle} color="text-critical" tip="Non encore pris en charge." />
          <QuickStat label="En traitement" value={stats.en_cours} icon={Loader2} color="text-warning" tip="En cours d'investigation." />
          <QuickStat label="Résolus" value={stats.resolu} icon={CheckCircle} color="text-success" tip="Clôturés avec mesures correctives." />
          <QuickStat label="Critiques" value={stats.critique} icon={AlertTriangle} color="text-critical" tip="Action immédiate requise." />
        </div>
      ) : (
        <div className="px-3 py-2 border-b border-border flex items-center gap-4 flex-shrink-0 bg-card">
          <QuickStat label="Total" value={fieldStats.total} icon={Wrench} tip="Signalements terrain des urgentistes." />
          <QuickStat label="Nouveaux" value={fieldStats.new} icon={AlertTriangle} color="text-critical" tip="Non encore traités." />
          <QuickStat label="Critiques" value={fieldStats.critical} icon={AlertTriangle} color="text-warning" tip="Gravité élevée ou critique." />
          <QuickStat label="Résolus" value={fieldStats.resolved} icon={CheckCircle} color="text-success" tip="Signalements résolus." />
          <QuickStat label="Liés mission" value={fieldStats.withDispatch} icon={Link2} color="text-primary" tip="Liés à un dispatch actif." />
        </div>
      )}

      {mainTab === "plaintes" && viewMode === "stats" ? (
        <StatsView stats={stats} />
      ) : mainTab === "plaintes" ? (
        <div className="flex-1 overflow-hidden">
          <ResizablePanelGroup direction="horizontal">
            <ResizablePanel defaultSize={55} minSize={35}>
              <div className="h-full flex flex-col">
                {/* Filtres plaintes */}
                <div className="px-3 py-1.5 border-b border-border flex items-center gap-2 flex-wrap flex-shrink-0">
                  <div className="relative">
                    <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-3 h-3 text-muted-foreground" />
                    <input type="text" placeholder="Rechercher..." value={search} onChange={e => setSearch(e.target.value)}
                      className="pl-7 pr-3 py-1 text-[11px] bg-muted border-none text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary w-48" />
                  </div>
                  <div className="flex items-center gap-0.5">
                    {(["all", "critique", "haute", "moyenne", "basse"] as const).map(p => (
                      <button key={p} onClick={() => setFilterPriority(p)}
                        className={cn("px-1.5 py-0.5 text-[9px] font-medium transition-colors",
                          filterPriority === p ? "bg-primary/10 text-primary" : "text-muted-foreground hover:text-foreground hover:bg-accent"
                        )}>{p === "all" ? "Toutes" : priorityLabels[p]}</button>
                    ))}
                  </div>
                  <div className="w-px h-4 bg-border" />
                  <div className="flex items-center gap-0.5">
                    {(["all", "nouveau", "en_cours", "enquete", "resolu", "classe", "transfere"] as const).map(s => (
                      <button key={s} onClick={() => setFilterStatus(s)}
                        className={cn("px-1.5 py-0.5 text-[9px] font-medium transition-colors",
                          filterStatus === s ? "bg-primary/10 text-primary" : "text-muted-foreground hover:text-foreground hover:bg-accent"
                        )}>{s === "all" ? "Tous" : statusLabels[s]}</button>
                    ))}
                  </div>
                </div>
                <div className="px-3 py-1 border-b border-border flex items-center gap-2 flex-shrink-0">
                  <div className="relative">
                    <button onClick={() => { setShowCategoryDropdown(!showCategoryDropdown); setShowProvinceDropdown(false); }}
                      className="flex items-center gap-1 px-2 py-0.5 text-[9px] font-medium text-muted-foreground hover:text-foreground bg-muted border border-border">
                      <Filter className="w-2.5 h-2.5" />
                      {filterCategory === "all" ? "Catégorie" : categoryLabels[filterCategory] || filterCategory}
                      <ChevronDown className="w-2.5 h-2.5" />
                    </button>
                    {showCategoryDropdown && (
                      <div className="absolute z-30 top-full left-0 mt-0.5 bg-card border border-border shadow-lg w-64 max-h-60 overflow-y-auto">
                        <button onClick={() => { setFilterCategory("all"); setShowCategoryDropdown(false); }}
                          className="w-full text-left px-2.5 py-1 text-[10px] hover:bg-accent text-muted-foreground">Toutes les catégories</button>
                        {Object.entries(categoryLabels).map(([key, label]) => (
                          <button key={key} onClick={() => { setFilterCategory(key); setShowCategoryDropdown(false); }}
                            className={cn("w-full text-left px-2.5 py-1 text-[10px] hover:bg-accent transition-colors",
                              filterCategory === key ? "bg-accent text-primary" : "text-foreground"
                            )}>{label}</button>
                        ))}
                      </div>
                    )}
                  </div>
                  <div className="relative">
                    <button onClick={() => { setShowProvinceDropdown(!showProvinceDropdown); setShowCategoryDropdown(false); }}
                      className="flex items-center gap-1 px-2 py-0.5 text-[9px] font-medium text-muted-foreground hover:text-foreground bg-muted border border-border">
                      <MapPin className="w-2.5 h-2.5" />
                      {filterProvince === "all" ? "Province" : filterProvince}
                      <ChevronDown className="w-2.5 h-2.5" />
                    </button>
                    {showProvinceDropdown && (
                      <div className="absolute z-30 top-full left-0 mt-0.5 bg-card border border-border shadow-lg w-48 max-h-60 overflow-y-auto">
                        <button onClick={() => { setFilterProvince("all"); setShowProvinceDropdown(false); }}
                          className="w-full text-left px-2.5 py-1 text-[10px] hover:bg-accent text-muted-foreground">Toutes les provinces</button>
                        {provinces.map(p => (
                          <button key={p} onClick={() => { setFilterProvince(p); setShowProvinceDropdown(false); }}
                            className={cn("w-full text-left px-2.5 py-1 text-[10px] hover:bg-accent transition-colors",
                              filterProvince === p ? "bg-accent text-primary" : "text-foreground"
                            )}>{p}</button>
                        ))}
                      </div>
                    )}
                  </div>
                  <span className="text-[9px] text-muted-foreground ml-auto">{filtered.length} résultat{filtered.length > 1 ? "s" : ""}</span>
                </div>
                <div className="flex-1 overflow-auto">
                  <div className="p-2.5 space-y-1.5">
                    {filtered.length === 0 ? (
                      <div className="flex flex-col items-center justify-center py-12 text-center">
                        <FileText className="w-8 h-8 text-muted-foreground/20 mb-3" />
                        <p className="text-[10px] text-muted-foreground">Aucun signalement trouvé</p>
                      </div>
                    ) : filtered.map(sig => (
                      <button key={sig.id} onClick={() => setSelectedId(sig.id)}
                        className={cn("w-full text-left border p-2.5 transition-all",
                          selectedId === sig.id ? "border-primary/50 bg-primary/5" : "border-border hover:border-primary/20 hover:bg-accent/30"
                        )}>
                        <div className="flex items-start justify-between mb-1">
                          <div className="flex items-center gap-1.5">
                            <span className={cn("text-[9px] px-1 py-0.5 font-semibold border", statusBg[sig.status] || "", statusColors[sig.status] || "")}>
                              {statusLabels[sig.status] || sig.status}
                            </span>
                            <span className={cn("text-[9px] font-medium", priorityColors[sig.priority] || "")}>
                              {priorityLabels[sig.priority] || sig.priority}
                            </span>
                            {sig.is_anonymous && (
                              <span className="text-[8px] px-1 py-0.5 bg-warning/15 text-warning border border-warning/25 font-semibold">
                                <ShieldAlert className="w-2.5 h-2.5 inline mr-0.5" />Anonyme
                              </span>
                            )}
                          </div>
                          <span className="text-[9px] text-muted-foreground font-mono">{sig.reference}</span>
                        </div>
                        <div className="text-[11px] font-medium text-foreground mb-0.5 line-clamp-1">{sig.title}</div>
                        <div className="text-[9px] text-muted-foreground mb-1.5 line-clamp-2">{sig.description}</div>
                        <div className="flex items-center gap-2 text-[9px] text-muted-foreground">
                          <span className="flex items-center gap-0.5"><MapPin className="w-2.5 h-2.5" />{sig.commune || ""}, {sig.province}</span>
                          <span className="flex items-center gap-0.5"><Calendar className="w-2.5 h-2.5" />{new Date(sig.created_at || "").toLocaleDateString("fr-FR")}</span>
                          {sig.structure_name && <span className="flex items-center gap-0.5"><Building2 className="w-2.5 h-2.5" />{sig.structure_name}</span>}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </ResizablePanel>
            <ResizableHandle withHandle />
            <ResizablePanel defaultSize={45} minSize={25}>
              <div className="h-full bg-card flex flex-col overflow-hidden">
                {selected ? (
                  <SignalementDetail key={selected.id} signalement={selected} onClose={() => setSelectedId(null)} />
                ) : (
                  <div className="flex-1 flex items-center justify-center p-6 text-center">
                    <div>
                      <AlertTriangle className="w-8 h-8 text-muted-foreground/20 mx-auto mb-3" />
                      <p className="text-[10px] text-muted-foreground">Sélectionnez un signalement</p>
                    </div>
                  </div>
                )}
              </div>
            </ResizablePanel>
          </ResizablePanelGroup>
        </div>
      ) : (
        /* ─── TERRAIN TAB ─── */
        <div className="flex-1 overflow-hidden">
          <ResizablePanelGroup direction="horizontal">
            <ResizablePanel defaultSize={55} minSize={35}>
              <div className="h-full flex flex-col">
                <div className="px-3 py-1.5 border-b border-border flex items-center gap-2 flex-wrap flex-shrink-0">
                  <div className="relative">
                    <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-3 h-3 text-muted-foreground" />
                    <input type="text" placeholder="Rechercher..." value={search} onChange={e => setSearch(e.target.value)}
                      className="pl-7 pr-3 py-1 text-[11px] bg-muted border-none text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary w-48" />
                  </div>
                  <div className="flex items-center gap-0.5">
                    {(["all", "critical", "high", "medium", "low"] as const).map(s => (
                      <button key={s} onClick={() => setFilterFieldSeverity(s)}
                        className={cn("px-1.5 py-0.5 text-[9px] font-medium transition-colors",
                          filterFieldSeverity === s ? "bg-primary/10 text-primary" : "text-muted-foreground hover:text-foreground hover:bg-accent"
                        )}>{s === "all" ? "Toutes" : fieldSeverityLabels[s]}</button>
                    ))}
                  </div>
                  <div className="w-px h-4 bg-border" />
                  <div className="flex items-center gap-0.5">
                    {(["all", "new", "acknowledged", "in_progress", "resolved"] as const).map(s => (
                      <button key={s} onClick={() => setFilterFieldStatus(s)}
                        className={cn("px-1.5 py-0.5 text-[9px] font-medium transition-colors",
                          filterFieldStatus === s ? "bg-primary/10 text-primary" : "text-muted-foreground hover:text-foreground hover:bg-accent"
                        )}>{s === "all" ? "Tous" : fieldStatusLabels[s]}</button>
                    ))}
                  </div>
                </div>
                <div className="px-3 py-1 border-b border-border flex items-center gap-2 flex-shrink-0">
                  <div className="flex items-center gap-0.5">
                    {(["all", ...Object.keys(fieldCategoryLabels)] as const).map(c => (
                      <button key={c} onClick={() => setFilterFieldCategory(c)}
                        className={cn("px-1.5 py-0.5 text-[9px] font-medium transition-colors",
                          filterFieldCategory === c ? "bg-primary/10 text-primary" : "text-muted-foreground hover:text-foreground hover:bg-accent"
                        )}>{c === "all" ? "Toutes" : fieldCategoryLabels[c] || c}</button>
                    ))}
                  </div>
                  <span className="text-[9px] text-muted-foreground ml-auto">{filteredFieldReports.length} résultat{filteredFieldReports.length > 1 ? "s" : ""}</span>
                </div>
                <div className="flex-1 overflow-auto">
                  <div className="p-2.5 space-y-1.5">
                    {filteredFieldReports.length === 0 ? (
                      <div className="flex flex-col items-center justify-center py-12 text-center">
                        <Wrench className="w-8 h-8 text-muted-foreground/20 mb-3" />
                        <p className="text-[10px] text-muted-foreground">Aucun signalement terrain</p>
                      </div>
                    ) : filteredFieldReports.map(r => {
                      const CatIcon = fieldCategoryIcons[r.category] || HelpCircle;
                      return (
                        <button key={r.id} onClick={() => setSelectedId(r.id)}
                          className={cn("w-full text-left border p-2.5 transition-all",
                            selectedId === r.id ? "border-primary/50 bg-primary/5" : "border-border hover:border-primary/20 hover:bg-accent/30"
                          )}>
                          <div className="flex items-start justify-between mb-1">
                            <div className="flex items-center gap-1.5">
                              <span className={cn("text-[9px] px-1 py-0.5 font-semibold border", fieldStatusBg[r.status || "new"] || "", fieldStatusColors[r.status || "new"] || "")}>
                                {fieldStatusLabels[r.status || "new"] || r.status}
                              </span>
                              <span className={cn("text-[9px] font-medium", fieldSeverityColors[r.severity] || "")}>
                                {fieldSeverityLabels[r.severity] || r.severity}
                              </span>
                            </div>
                            <span className="text-[9px] text-muted-foreground font-mono">
                              {new Date(r.created_at || "").toLocaleDateString("fr-FR")}
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5 mb-1">
                            <CatIcon className="w-3 h-3 text-muted-foreground flex-shrink-0" />
                            <span className="text-[11px] font-medium text-foreground">{fieldCategoryLabels[r.category] || r.category}</span>
                          </div>
                          <div className="text-[9px] text-muted-foreground mb-1.5 line-clamp-2">{r.description}</div>
                          <div className="flex items-center gap-2 text-[9px] text-muted-foreground flex-wrap">
                            {reporterNamesMap[r.user_id] && (
                              <span className="flex items-center gap-0.5 text-foreground font-medium">
                                <User className="w-2.5 h-2.5" /> {reporterNamesMap[r.user_id].name}
                              </span>
                            )}
                            {r.dispatch_id && <span className="flex items-center gap-0.5 text-primary"><Link2 className="w-2.5 h-2.5" /> Mission liée</span>}
                            {r.location_lat && r.location_lng && <span className="flex items-center gap-0.5"><MapPin className="w-2.5 h-2.5" /> GPS</span>}
                            {(r.media_urls?.length ?? 0) > 0 && <span className="flex items-center gap-0.5 text-primary"><Image className="w-2.5 h-2.5" /> {r.media_urls!.length} photo{r.media_urls!.length > 1 ? "s" : ""}</span>}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </ResizablePanel>
            <ResizableHandle withHandle />
            <ResizablePanel defaultSize={45} minSize={25}>
              <div className="h-full bg-card flex flex-col overflow-hidden">
                {selectedFieldReport ? (
                  <FieldReportDetail key={selectedFieldReport.id} report={selectedFieldReport} onClose={() => setSelectedId(null)} />
                ) : (
                  <div className="flex-1 flex items-center justify-center p-6 text-center">
                    <div>
                      <Wrench className="w-8 h-8 text-muted-foreground/20 mx-auto mb-3" />
                      <p className="text-[10px] text-muted-foreground">Sélectionnez un signalement terrain</p>
                    </div>
                  </div>
                )}
              </div>
            </ResizablePanel>
          </ResizablePanelGroup>
        </div>
      )}
    </div>
  );
}

function downloadCSV(content: string, name: string) {
  const blob = new Blob([content], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${name}_${new Date().toISOString().split("T")[0]}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

// ─── Field Report Detail ────────────────────────────────────────────────────

function FieldReportDetail({ report: r, onClose }: { report: DBFieldReport; onClose: () => void }) {
  const updateReport = useUpdateFieldReport();
  const CatIcon = fieldCategoryIcons[r.category] || HelpCircle;
  const nextStatuses = fieldStatusTransitions[r.status || "new"] || [];
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<"detail" | "photos" | "reporter">("detail");

  const photos = r.media_urls?.filter(u => u && (u.endsWith('.jpg') || u.endsWith('.jpeg') || u.endsWith('.png') || u.endsWith('.webp') || u.includes('/incident-media/'))) || [];

  // Fetch reporter info from users_directory
  const { data: reporter } = useQuery({
    queryKey: ["field_report_reporter", r.user_id],
    queryFn: async () => {
      const { data } = await supabase
        .from("users_directory")
        .select("id, first_name, last_name, role, phone, email, matricule, grade, specialization, photo_url, status, assigned_unit_id")
        .eq("auth_user_id", r.user_id)
        .maybeSingle();
      return data;
    },
    enabled: !!r.user_id,
  });

  // Fetch linked incident
  const { data: linkedIncident } = useQuery({
    queryKey: ["field_report_incident", r.incident_id],
    queryFn: async () => {
      const { data } = await supabase
        .from("incidents")
        .select("id, reference, title, type, priority, status, caller_name, caller_phone, commune, created_at, location_lat, location_lng")
        .eq("id", r.incident_id!)
        .maybeSingle();
      return data;
    },
    enabled: !!r.incident_id,
  });

  // Fetch linked dispatch
  const { data: linkedDispatch } = useQuery({
    queryKey: ["field_report_dispatch", r.dispatch_id],
    queryFn: async () => {
      const { data } = await supabase
        .from("dispatches")
        .select("id, status, dispatched_at, arrived_at, completed_at, assigned_structure_name, assigned_structure_type, notes")
        .eq("id", r.dispatch_id!)
        .maybeSingle();
      return data;
    },
    enabled: !!r.dispatch_id,
  });

  // Fetch unit info
  const { data: linkedUnit } = useQuery({
    queryKey: ["field_report_unit", r.unit_id],
    queryFn: async () => {
      const { data } = await supabase
        .from("units")
        .select("id, callsign, type, vehicle_type, vehicle_plate")
        .eq("id", r.unit_id!)
        .maybeSingle();
      return data;
    },
    enabled: !!r.unit_id,
  });

  const handleStatusChange = (newStatus: string) => {
    updateReport.mutate({ id: r.id, status: newStatus });
  };

  const reporterName = reporter ? `${reporter.first_name || ""} ${reporter.last_name || ""}`.trim() : null;

  const roleLabels: Record<string, string> = {
    secouriste: "Secouriste", volontaire: "Volontaire", admin: "Administrateur",
    call_center: "Opérateur", superviseur: "Superviseur", hopital: "Hôpital", citoyen: "Citoyen",
  };

  return (
    <div className="flex flex-col h-full">
      <div className="p-3 border-b border-border flex-shrink-0">
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center gap-2">
            <span className={cn("text-[9px] px-1.5 py-0.5 font-semibold border", fieldStatusBg[r.status || "new"] || "", fieldStatusColors[r.status || "new"] || "")}>
              {fieldStatusLabels[r.status || "new"] || r.status}
            </span>
            <span className={cn("text-[9px] font-semibold", fieldSeverityColors[r.severity] || "")}>
              {fieldSeverityLabels[r.severity] || r.severity}
            </span>
          </div>
          <button onClick={onClose} className="p-1 hover:bg-accent text-muted-foreground"><X className="w-3 h-3" /></button>
        </div>
        <div className="flex items-center gap-1.5 mb-1">
          <CatIcon className="w-4 h-4 text-foreground" />
          <span className="text-sm font-semibold text-foreground">{fieldCategoryLabels[r.category] || r.category}</span>
        </div>
        <div className="text-[9px] text-muted-foreground flex items-center gap-2">
          <span>Signalé le {new Date(r.created_at || "").toLocaleString("fr-FR")}</span>
          {reporterName && <span className="text-foreground font-medium">par {reporterName}</span>}
        </div>
      </div>

      {/* Tabs */}
      <div className="flex border-b border-border flex-shrink-0">
        <button onClick={() => setActiveTab("detail")}
          className={cn("flex-1 py-1.5 text-[9px] uppercase tracking-wider font-semibold transition-colors",
            activeTab === "detail" ? "text-primary border-b-2 border-primary" : "text-muted-foreground hover:text-foreground"
          )}>Détails</button>
        <button onClick={() => setActiveTab("reporter")}
          className={cn("flex-1 py-1.5 text-[9px] uppercase tracking-wider font-semibold transition-colors",
            activeTab === "reporter" ? "text-primary border-b-2 border-primary" : "text-muted-foreground hover:text-foreground"
          )}>
          <User className="w-2.5 h-2.5 inline mr-0.5" />Rapporteur
        </button>
        <button onClick={() => setActiveTab("photos")}
          className={cn("flex-1 py-1.5 text-[9px] uppercase tracking-wider font-semibold transition-colors",
            activeTab === "photos" ? "text-primary border-b-2 border-primary" : "text-muted-foreground hover:text-foreground"
          )}>
          Photos ({photos.length})
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        {activeTab === "detail" ? (
          <>
            <div>
              <div className="text-[9px] uppercase tracking-wider text-muted-foreground font-semibold mb-1">Description</div>
              <p className="text-[11px] text-foreground leading-relaxed">{r.description}</p>
            </div>

            <div className="border-t border-border pt-3 space-y-1.5 text-xs">
              <div className="text-[9px] uppercase tracking-wider text-muted-foreground font-semibold mb-1.5">Informations</div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Catégorie</span>
                <span className="text-foreground flex items-center gap-1"><CatIcon className="w-3 h-3" /> {fieldCategoryLabels[r.category] || r.category}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Gravité</span>
                <span className={cn("font-medium", fieldSeverityColors[r.severity] || "")}>{fieldSeverityLabels[r.severity] || r.severity}</span>
              </div>
              {r.location_lat && r.location_lng && (
                <div className="flex justify-between items-center">
                  <span className="text-muted-foreground">Position GPS</span>
                  <CopyableCoordinates lat={r.location_lat} lng={r.location_lng} className="text-[10px]" />
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-muted-foreground">Date</span>
                <span className="text-foreground">{new Date(r.created_at || "").toLocaleString("fr-FR")}</span>
              </div>
              {photos.length > 0 && (
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Photos jointes</span>
                  <span className="text-primary font-semibold">{photos.length}</span>
                </div>
              )}
            </div>

            {/* Linked Unit */}
            {linkedUnit && (
              <div className="border-t border-border pt-3 space-y-1.5 text-xs">
                <div className="text-[9px] uppercase tracking-wider text-muted-foreground font-semibold mb-1.5 flex items-center gap-1">
                  <Truck className="w-3 h-3" /> Unité assignée
                </div>
                <div className="flex justify-between"><span className="text-muted-foreground">Indicatif</span><span className="text-foreground font-semibold">{linkedUnit.callsign}</span></div>
                {linkedUnit.type && <div className="flex justify-between"><span className="text-muted-foreground">Type</span><span className="text-foreground">{linkedUnit.type}</span></div>}
                {linkedUnit.vehicle_type && <div className="flex justify-between"><span className="text-muted-foreground">Véhicule</span><span className="text-foreground">{linkedUnit.vehicle_type} {linkedUnit.vehicle_plate ? `(${linkedUnit.vehicle_plate})` : ""}</span></div>}
              </div>
            )}

            {/* Linked Incident */}
            {linkedIncident && (
              <div className="border-t border-border pt-3 space-y-1.5 text-xs">
                <div className="text-[9px] uppercase tracking-wider text-muted-foreground font-semibold mb-1.5 flex items-center gap-1">
                  <AlertTriangle className="w-3 h-3" /> Incident lié
                </div>
                <div className="flex justify-between"><span className="text-muted-foreground">Référence</span><span className="text-primary font-mono text-[9px]">{linkedIncident.reference}</span></div>
                <div className="flex justify-between"><span className="text-muted-foreground">Titre</span><span className="text-foreground">{linkedIncident.title}</span></div>
                <div className="flex justify-between"><span className="text-muted-foreground">Type</span><span className="text-foreground">{linkedIncident.type}</span></div>
                <div className="flex justify-between"><span className="text-muted-foreground">Priorité</span><span className={cn("font-semibold", linkedIncident.priority === "critical" ? "text-critical" : linkedIncident.priority === "high" ? "text-warning" : "text-foreground")}>{linkedIncident.priority}</span></div>
                <div className="flex justify-between"><span className="text-muted-foreground">Statut</span><span className="text-foreground">{linkedIncident.status}</span></div>
                {linkedIncident.caller_name && <div className="flex justify-between"><span className="text-muted-foreground">Appelant</span><span className="text-foreground">{linkedIncident.caller_name}</span></div>}
                {linkedIncident.caller_phone && <div className="flex justify-between"><span className="text-muted-foreground">Tél. appelant</span><span className="text-foreground font-mono">{linkedIncident.caller_phone}</span></div>}
                {linkedIncident.commune && <div className="flex justify-between"><span className="text-muted-foreground">Commune</span><span className="text-foreground">{linkedIncident.commune}</span></div>}
                {linkedIncident.location_lat && linkedIncident.location_lng && (
                  <div className="flex justify-between items-center"><span className="text-muted-foreground">GPS incident</span><CopyableCoordinates lat={linkedIncident.location_lat} lng={linkedIncident.location_lng} className="text-[10px]" /></div>
                )}
              </div>
            )}

            {/* Linked Dispatch */}
            {linkedDispatch && (
              <div className="border-t border-border pt-3 space-y-1.5 text-xs">
                <div className="text-[9px] uppercase tracking-wider text-muted-foreground font-semibold mb-1.5 flex items-center gap-1">
                  <Link2 className="w-3 h-3" /> Mission (Dispatch)
                </div>
                <div className="flex justify-between"><span className="text-muted-foreground">Statut mission</span><span className="text-foreground font-semibold">{linkedDispatch.status}</span></div>
                <div className="flex justify-between"><span className="text-muted-foreground">Envoyé le</span><span className="text-foreground">{new Date(linkedDispatch.dispatched_at).toLocaleString("fr-FR")}</span></div>
                {linkedDispatch.arrived_at && <div className="flex justify-between"><span className="text-muted-foreground">Arrivé le</span><span className="text-foreground">{new Date(linkedDispatch.arrived_at).toLocaleString("fr-FR")}</span></div>}
                {linkedDispatch.completed_at && <div className="flex justify-between"><span className="text-muted-foreground">Terminé le</span><span className="text-foreground">{new Date(linkedDispatch.completed_at).toLocaleString("fr-FR")}</span></div>}
                {linkedDispatch.assigned_structure_name && (
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Structure assignée</span>
                    <span className="text-foreground flex items-center gap-1"><Building2 className="w-3 h-3" />{linkedDispatch.assigned_structure_name}</span>
                  </div>
                )}
                {linkedDispatch.notes && (
                  <div className="mt-1">
                    <span className="text-muted-foreground text-[9px]">Notes :</span>
                    <p className="text-[10px] text-foreground mt-0.5">{linkedDispatch.notes}</p>
                  </div>
                )}
              </div>
            )}

            {/* Actions */}
            <div className="border-t border-border pt-3 space-y-1.5">
              <div className="text-[9px] uppercase tracking-wider text-muted-foreground font-semibold mb-1.5">Actions</div>
              {nextStatuses.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {nextStatuses.map(st => {
                    const actionLabels: Record<string, { label: string; icon: React.ElementType }> = {
                      acknowledged: { label: "Prendre en compte", icon: CheckCircle },
                      in_progress: { label: "Mettre en traitement", icon: Loader2 },
                      resolved: { label: "Marquer résolu", icon: CheckCircle },
                    };
                    const action = actionLabels[st] || { label: fieldStatusLabels[st], icon: ChevronRight };
                    const ActionIcon = action.icon;
                    return (
                      <button key={st} onClick={() => handleStatusChange(st)}
                        className={cn(
                          "flex items-center gap-1.5 px-3 py-1.5 text-[10px] font-semibold border transition-colors",
                          st === "resolved" ? "border-success/30 bg-success/10 text-success hover:bg-success/20"
                          : st === "acknowledged" ? "border-warning/30 bg-warning/10 text-warning hover:bg-warning/20"
                          : "border-primary/30 bg-primary/10 text-primary hover:bg-primary/20"
                        )}>
                        <ActionIcon className="w-3 h-3" />
                        {action.label}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="flex items-center gap-1.5 text-[9px] text-success">
                  <CheckCircle className="w-3 h-3" />
                  <span className="italic">Signalement résolu — aucune action requise.</span>
                </div>
              )}
            </div>
          </>
        ) : activeTab === "reporter" ? (
          /* Reporter tab */
          <div className="space-y-3">
            {reporter ? (
              <>
                <div className="flex items-center gap-3">
                  {reporter.photo_url ? (
                    <img src={reporter.photo_url} alt={reporterName || "Rapporteur"} className="w-12 h-12 rounded-full object-cover border-2 border-border" />
                  ) : (
                    <div className="w-12 h-12 rounded-full bg-primary/10 border-2 border-primary/20 flex items-center justify-center text-primary font-bold text-sm">
                      {(reporter.first_name?.[0] || "").toUpperCase()}{(reporter.last_name?.[0] || "").toUpperCase()}
                    </div>
                  )}
                  <div>
                    <div className="text-sm font-semibold text-foreground">{reporterName || "—"}</div>
                    <div className="text-[10px] text-muted-foreground">{roleLabels[reporter.role] || reporter.role}</div>
                    {reporter.status && (
                      <span className={cn("text-[8px] px-1.5 py-0.5 font-semibold border mt-0.5 inline-block",
                        reporter.status === "online" ? "bg-success/10 border-success/20 text-success" : "bg-muted border-border text-muted-foreground"
                      )}>
                        {reporter.status === "online" ? "En ligne" : reporter.status === "busy" ? "Occupé" : "Hors ligne"}
                      </span>
                    )}
                  </div>
                </div>

                <div className="border-t border-border pt-3 space-y-1.5 text-xs">
                  <div className="text-[9px] uppercase tracking-wider text-muted-foreground font-semibold mb-1.5">Identité</div>
                  {reporter.matricule && <div className="flex justify-between"><span className="text-muted-foreground">Matricule</span><span className="text-foreground font-mono">{reporter.matricule}</span></div>}
                  {reporter.grade && <div className="flex justify-between"><span className="text-muted-foreground">Grade</span><span className="text-foreground">{reporter.grade}</span></div>}
                  {reporter.specialization && <div className="flex justify-between"><span className="text-muted-foreground">Spécialisation</span><span className="text-foreground">{reporter.specialization}</span></div>}
                  <div className="flex justify-between"><span className="text-muted-foreground">Rôle</span><span className="text-foreground">{roleLabels[reporter.role] || reporter.role}</span></div>
                </div>

                <div className="border-t border-border pt-3 space-y-1.5 text-xs">
                  <div className="text-[9px] uppercase tracking-wider text-muted-foreground font-semibold mb-1.5">Contact</div>
                  {reporter.phone && <div className="flex justify-between"><span className="text-muted-foreground">Téléphone</span><span className="text-foreground font-mono">{reporter.phone}</span></div>}
                  {reporter.email && <div className="flex justify-between"><span className="text-muted-foreground">Email</span><span className="text-foreground text-[10px]">{reporter.email}</span></div>}
                </div>

                {reporter.phone && (
                  <div className="border-t border-border pt-3">
                    <a href={`tel:${(reporter.phone || "").replace(/\s/g, "")}`}
                      className="w-full flex items-center justify-center gap-1.5 px-3 py-1.5 text-[10px] font-semibold bg-primary text-primary-foreground hover:bg-primary/90 transition-colors">
                      <Phone className="w-3 h-3" /> Appeler le rapporteur
                    </a>
                  </div>
                )}
              </>
            ) : (
              <div className="flex flex-col items-center py-8 text-center">
                <User className="w-6 h-6 text-muted-foreground/20 mb-2" />
                <p className="text-[10px] text-muted-foreground">Informations du rapporteur indisponibles</p>
                <p className="text-[9px] text-muted-foreground/60 mt-1 font-mono">{r.user_id.slice(0, 8)}…</p>
              </div>
            )}
          </div>
        ) : (
          /* Photos tab */
          <div className="space-y-2">
            {photos.length === 0 ? (
              <div className="flex flex-col items-center py-8 text-center">
                <Image className="w-6 h-6 text-muted-foreground/20 mb-2" />
                <p className="text-[10px] text-muted-foreground">Aucune photo jointe à ce signalement</p>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-1.5">
                {photos.map((url, idx) => (
                  <div key={idx} className="border border-border bg-muted aspect-video relative group cursor-pointer hover:border-primary/30 transition-colors overflow-hidden"
                    onClick={() => setLightboxUrl(url)}>
                    <img src={url} alt={`Photo signalement ${idx + 1}`} className="w-full h-full object-cover" loading="lazy" />
                    <div className="absolute inset-0 bg-black/0 group-hover:bg-black/20 transition-colors flex items-center justify-center">
                      <Eye className="w-4 h-4 text-white opacity-0 group-hover:opacity-100 transition-opacity" />
                    </div>
                    <div className="absolute bottom-0 left-0 right-0 bg-black/50 px-1 py-0.5 text-[8px] text-white">
                      Photo {idx + 1}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Lightbox */}
      {lightboxUrl && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center" onClick={() => setLightboxUrl(null)}>
          <button className="absolute top-4 right-4 text-white hover:text-white/80" onClick={() => setLightboxUrl(null)}><X className="w-6 h-6" /></button>
          <img src={lightboxUrl} alt="Photo signalement" className="max-w-[90vw] max-h-[90vh] object-contain" onClick={e => e.stopPropagation()} />
        </div>
      )}
    </div>
  );
}

// ─── Détail Plainte Citoyenne ───────────────────────────────────────────────

function SignalementDetail({ signalement: s, onClose }: { signalement: DBSignalement; onClose: () => void }) {
  const [activeTab, setActiveTab] = useState<"detail" | "media" | "suivi">("detail");
  const [newNote, setNewNote] = useState("");
  const [assignedTo, setAssignedTo] = useState(s.assigned_to || "");
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const { data: notes = [] } = useSignalementNotes(s.id);
  const { data: media = [] } = useSignalementMedia(s.id);
  const updateSignalement = useUpdateSignalement();
  const createNote = useCreateSignalementNote();
  const { operator } = useAuth();

  const operatorName = operator ? `${operator.firstName} ${operator.lastName}`.trim() : "Opérateur";

  const handleAddNote = () => {
    if (!newNote.trim()) return;
    createNote.mutate({ signalement_id: s.id, author: operatorName, text: newNote.trim() });
    setNewNote("");
  };

  const handleStatusChange = (newStatus: string) => {
    const allowed = allowedTransitions[s.status] || [];
    if (!allowed.includes(newStatus)) return;
    updateSignalement.mutate({ id: s.id, status: newStatus });
  };

  const handleSaveAssignment = () => {
    if (assignedTo.trim() !== (s.assigned_to || "")) {
      updateSignalement.mutate({ id: s.id, assigned_to: assignedTo.trim() || null } as any);
    }
  };

  const nextStatuses = allowedTransitions[s.status] || [];

  return (
    <div className="flex flex-col h-full">
      <div className="p-3 border-b border-border flex-shrink-0">
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center gap-2">
            <span className={cn("text-[9px] px-1.5 py-0.5 font-semibold border", statusBg[s.status] || "", statusColors[s.status] || "")}>
              {statusLabels[s.status] || s.status}
            </span>
            <span className={cn("text-[9px] font-semibold", priorityColors[s.priority] || "")}>
              {priorityLabels[s.priority] || s.priority}
            </span>
            <span className="text-[9px] text-muted-foreground font-mono">{s.reference}</span>
            {s.is_anonymous && (
              <span className="text-[8px] px-1.5 py-0.5 bg-warning/15 text-warning border border-warning/25 font-semibold">
                <ShieldAlert className="w-2.5 h-2.5 inline mr-0.5" />Anonyme
              </span>
            )}
          </div>
          <button onClick={onClose} className="p-1 hover:bg-accent text-muted-foreground"><X className="w-3 h-3" /></button>
        </div>
        <div className="text-sm font-semibold text-foreground mb-1">{s.title}</div>
        <div className="text-[9px] text-muted-foreground">
          {categoryLabels[s.category] || s.category} · {s.commune || ""}, {s.province}
        </div>
      </div>

      <div className="flex border-b border-border flex-shrink-0">
        {(["detail", "media", "suivi"] as const).map(tab => (
          <button key={tab} onClick={() => setActiveTab(tab)}
            className={cn("flex-1 py-1.5 text-[9px] uppercase tracking-wider font-semibold transition-colors",
              activeTab === tab ? "text-primary border-b-2 border-primary" : "text-muted-foreground hover:text-foreground"
            )}>
            {tab === "detail" ? "Détails" : tab === "media" ? `Médias (${media.length})` : `Suivi (${notes.length})`}
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto">
        {activeTab === "detail" && (
          <div className="p-3 space-y-3">
            <div>
              <div className="text-[9px] uppercase tracking-wider text-muted-foreground font-semibold mb-1">Description</div>
              <p className="text-[11px] text-foreground leading-relaxed">{s.description || "—"}</p>
            </div>
            <div className="border-t border-border pt-3 space-y-1.5 text-xs">
              <div className="text-[9px] uppercase tracking-wider text-muted-foreground font-semibold mb-1.5">Informations</div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Plaignant</span>
                <span className="text-foreground">
                  {s.is_anonymous ? (
                    <span className="flex items-center gap-1 text-warning"><ShieldAlert className="w-3 h-3" /> Anonyme</span>
                  ) : (s.citizen_name || "—")}
                </span>
              </div>
              {!s.is_anonymous && s.citizen_phone && (
                <div className="flex justify-between"><span className="text-muted-foreground">Téléphone</span><span className="text-foreground font-mono">{s.citizen_phone}</span></div>
              )}
              <div className="flex justify-between"><span className="text-muted-foreground">Province</span><span className="text-foreground">{s.province}</span></div>
              <div className="flex justify-between"><span className="text-muted-foreground">Ville / Commune</span><span className="text-foreground">{s.ville} / {s.commune || "—"}</span></div>
              {s.structure_name && (
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Structure</span>
                  <span className="text-foreground flex items-center gap-1">
                    {s.structure_id ? (
                      <button className="text-primary hover:underline flex items-center gap-0.5" title="Voir la fiche structure">
                        <Building2 className="w-3 h-3" />{s.structure_name}
                      </button>
                    ) : s.structure_name}
                  </span>
                </div>
              )}
              {s.lat && s.lng && (
                <div className="flex justify-between items-center"><span className="text-muted-foreground">Position GPS</span><CopyableCoordinates lat={s.lat!} lng={s.lng!} className="text-[10px]" /></div>
              )}
              <div className="flex justify-between"><span className="text-muted-foreground">Date</span><span className="text-foreground">{new Date(s.created_at || "").toLocaleString("fr-FR")}</span></div>
            </div>

            <div className="border-t border-border pt-3 space-y-1.5">
              <div className="text-[9px] uppercase tracking-wider text-muted-foreground font-semibold mb-1.5 flex items-center gap-1">
                <UserCheck className="w-3 h-3" /> Enquêteur assigné
              </div>
              <div className="flex gap-1.5">
                <input type="text" value={assignedTo} onChange={e => setAssignedTo(e.target.value)}
                  placeholder="Nom de l'enquêteur..."
                  className="flex-1 px-2 py-1 bg-muted text-[10px] text-foreground border border-border placeholder:text-muted-foreground/50 focus:outline-none focus:ring-1 focus:ring-primary" />
                <button onClick={handleSaveAssignment}
                  disabled={assignedTo.trim() === (s.assigned_to || "")}
                  className="px-2 py-1 bg-primary text-primary-foreground text-[10px] hover:bg-primary/90 transition-colors disabled:opacity-40 disabled:cursor-not-allowed">
                  <Save className="w-2.5 h-2.5" />
                </button>
              </div>
            </div>

            <div className="border-t border-border pt-3 space-y-1.5">
              <div className="text-[9px] uppercase tracking-wider text-muted-foreground font-semibold mb-1.5">Changer le statut</div>
              {nextStatuses.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {nextStatuses.map(st => (
                    <button key={st} onClick={() => handleStatusChange(st)}
                      className="px-2.5 py-1 text-[9px] font-medium border border-border text-foreground hover:bg-accent hover:border-primary/30 transition-colors">
                      {statusLabels[st]}
                    </button>
                  ))}
                </div>
              ) : (
                <p className="text-[9px] text-muted-foreground italic">Ce signalement est en statut final.</p>
              )}
            </div>

            {!s.is_anonymous && s.citizen_phone && (
              <div className="border-t border-border pt-3">
                <a href={`tel:${(s.citizen_phone || "").replace(/\s/g, "")}`}
                  className="w-full flex items-center justify-center gap-1.5 px-3 py-1.5 text-[10px] font-semibold bg-primary text-primary-foreground hover:bg-primary/90 transition-colors">
                  <Phone className="w-3 h-3" /> Appeler le plaignant
                </a>
              </div>
            )}
          </div>
        )}

        {activeTab === "media" && (
          <div className="p-3 space-y-2">
            {media.length === 0 ? (
              <div className="flex flex-col items-center py-8 text-center">
                <Image className="w-6 h-6 text-muted-foreground/20 mb-2" />
                <p className="text-[10px] text-muted-foreground">Aucun média joint</p>
              </div>
            ) : (
              <>
                {media.filter(m => m.type === "image").length > 0 && (
                  <div>
                    <div className="text-[9px] uppercase tracking-wider text-muted-foreground font-semibold mb-1.5 flex items-center gap-1">
                      <Image className="w-2.5 h-2.5" /> Photos ({media.filter(m => m.type === "image").length})
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      {media.filter(m => m.type === "image").map(m => (
                        <div key={m.id} className="border border-border bg-muted aspect-video relative group cursor-pointer hover:border-primary/30 transition-colors overflow-hidden"
                          onClick={() => setLightboxUrl(m.url)}>
                          <img src={m.thumbnail || m.url} alt={m.filename} className="w-full h-full object-cover" loading="lazy" />
                          <div className="absolute inset-0 bg-black/0 group-hover:bg-black/20 transition-colors flex items-center justify-center">
                            <Eye className="w-4 h-4 text-white opacity-0 group-hover:opacity-100 transition-opacity" />
                          </div>
                          <div className="absolute bottom-0 left-0 right-0 bg-black/50 px-1 py-0.5 text-[8px] text-white truncate">{m.filename}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                {media.filter(m => m.type === "video").length > 0 && (
                  <div>
                    <div className="text-[9px] uppercase tracking-wider text-muted-foreground font-semibold mb-1.5 flex items-center gap-1">
                      <Video className="w-2.5 h-2.5" /> Vidéos ({media.filter(m => m.type === "video").length})
                    </div>
                    {media.filter(m => m.type === "video").map(m => (
                      <div key={m.id} className="border border-border bg-muted mb-1.5">
                        <video controls className="w-full max-h-48" preload="metadata" poster={m.thumbnail || undefined}>
                          <source src={m.url} />
                        </video>
                        <div className="px-2 py-1 flex items-center justify-between">
                          <span className="text-[9px] text-muted-foreground truncate">{m.filename}</span>
                          <a href={m.url} target="_blank" rel="noopener noreferrer" className="text-primary hover:text-primary/80"><ExternalLink className="w-3 h-3" /></a>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                {media.filter(m => m.type === "audio").length > 0 && (
                  <div>
                    <div className="text-[9px] uppercase tracking-wider text-muted-foreground font-semibold mb-1.5 flex items-center gap-1">
                      <Mic className="w-2.5 h-2.5" /> Audios ({media.filter(m => m.type === "audio").length})
                    </div>
                    {media.filter(m => m.type === "audio").map(m => (
                      <div key={m.id} className="border border-border bg-muted p-2 mb-1.5">
                        <div className="flex items-center gap-2 mb-1.5">
                          <Mic className="w-3 h-3 text-muted-foreground flex-shrink-0" />
                          <span className="text-[10px] text-foreground truncate flex-1">{m.filename}</span>
                          {m.duration != null && (
                            <span className="text-[9px] text-muted-foreground flex-shrink-0">
                              {Math.floor(m.duration / 60)}:{String(m.duration % 60).padStart(2, "0")}
                            </span>
                          )}
                          <a href={m.url} target="_blank" rel="noopener noreferrer" className="text-primary hover:text-primary/80 flex-shrink-0"><ExternalLink className="w-3 h-3" /></a>
                        </div>
                        <audio controls className="w-full h-8" preload="metadata"><source src={m.url} /></audio>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
            {lightboxUrl && (
              <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center" onClick={() => setLightboxUrl(null)}>
                <button className="absolute top-4 right-4 text-white hover:text-white/80" onClick={() => setLightboxUrl(null)}><X className="w-6 h-6" /></button>
                <img src={lightboxUrl} alt="Preuve" className="max-w-[90vw] max-h-[90vh] object-contain" onClick={e => e.stopPropagation()} />
              </div>
            )}
          </div>
        )}

        {activeTab === "suivi" && (
          <SuiviTab notes={notes} newNote={newNote} setNewNote={setNewNote} onAddNote={handleAddNote} />
        )}
      </div>
    </div>
  );
}

// ─── Suivi Tab ──────────────────────────────────────────────────────────────

function SuiviTab({ notes, newNote, setNewNote, onAddNote }: {
  notes: DBSignalementNote[]; newNote: string; setNewNote: (v: string) => void; onAddNote: () => void;
}) {
  const bottomRef = useRef<HTMLDivElement>(null);
  useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: "smooth" }); }, [notes.length]);

  return (
    <div className="flex flex-col h-full">
      <div className="p-2.5 border-b border-border flex-shrink-0">
        <div className="flex gap-1.5">
          <input type="text" value={newNote} onChange={e => setNewNote(e.target.value)}
            onKeyDown={e => e.key === "Enter" && onAddNote()} placeholder="Ajouter une note de suivi..."
            className="flex-1 px-2 py-1 bg-muted text-[10px] text-foreground border border-border placeholder:text-muted-foreground/50 focus:outline-none focus:ring-1 focus:ring-primary" />
          <button onClick={onAddNote} disabled={!newNote.trim()} className="px-2 py-1 bg-primary text-primary-foreground text-[10px] hover:bg-primary/90 transition-colors disabled:opacity-40">
            <MessageSquare className="w-2.5 h-2.5" />
          </button>
        </div>
      </div>
      <div className="flex-1 overflow-y-auto p-2.5 space-y-2">
        {notes.map(note => (
          <div key={note.id} className="border-l-2 border-border pl-2.5 py-0.5">
            <div className="flex items-center gap-1.5 mb-0.5">
              <span className="text-[9px] font-semibold text-foreground">{note.author}</span>
              <span className="text-[9px] text-muted-foreground font-mono">
                {new Date(note.created_at || "").toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}
              </span>
            </div>
            <p className="text-[10px] text-foreground">{note.text}</p>
          </div>
        ))}
        {notes.length === 0 && <p className="text-[9px] text-muted-foreground text-center py-4">Aucune note de suivi</p>}
        <div ref={bottomRef} />
      </div>
    </div>
  );
}

// ─── Stats View ─────────────────────────────────────────────────────────────

function StatsView({ stats }: { stats: { total: number; nouveau: number; en_cours: number; resolu: number; critique: number; anonymous: number; byCategory: { key: string; label: string; count: number }[]; byProvince: { province: string; count: number }[] } }) {
  return (
    <div className="flex-1 overflow-auto p-3 space-y-4">
      <div className="grid grid-cols-4 gap-3">
        <StatCard label="Total Signalements" value={String(stats.total)} color="text-foreground" />
        <StatCard label="Nouveaux" value={String(stats.nouveau)} color="text-critical" />
        <StatCard label="En traitement" value={String(stats.en_cours)} color="text-warning" />
        <StatCard label="Résolus" value={String(stats.resolu)} color="text-success" />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="border border-border p-3 bg-card">
          <div className="text-[9px] uppercase tracking-wider text-muted-foreground font-semibold mb-2">Par catégorie</div>
          <div className="space-y-1">
            {stats.byCategory.map(c => (
              <div key={c.key} className="flex items-center gap-2">
                <div className="flex-1 min-w-0"><div className="text-[10px] text-foreground truncate">{c.label}</div></div>
                <div className="w-24 h-1.5 bg-muted overflow-hidden flex-shrink-0">
                  <div className="h-full bg-primary" style={{ width: `${(c.count / Math.max(stats.total, 1)) * 100}%` }} />
                </div>
                <span className="text-[10px] font-semibold text-foreground tabular-nums w-6 text-right">{c.count}</span>
              </div>
            ))}
          </div>
        </div>
        <div className="border border-border p-3 bg-card">
          <div className="text-[9px] uppercase tracking-wider text-muted-foreground font-semibold mb-2">Par province</div>
          <div className="space-y-1">
            {stats.byProvince.map(p => (
              <div key={p.province} className="flex items-center gap-2">
                <div className="flex-1 min-w-0"><div className="text-[10px] text-foreground truncate">{p.province}</div></div>
                <div className="w-24 h-1.5 bg-muted overflow-hidden flex-shrink-0">
                  <div className="h-full bg-warning" style={{ width: `${(p.count / Math.max(stats.total, 1)) * 100}%` }} />
                </div>
                <span className="text-[10px] font-semibold text-foreground tabular-nums w-6 text-right">{p.count}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="grid grid-cols-3 gap-3">
        <StatCard label="Signalements critiques" value={String(stats.critique)} color="text-critical" />
        <StatCard label="Anonymes" value={String(stats.anonymous)} color="text-warning" />
        <StatCard label="Résolus %" value={stats.total > 0 ? `${Math.round((stats.resolu / stats.total) * 100)}%` : "0%"} color="text-success" />
      </div>
    </div>
  );
}

function StatCard({ label, value, color }: { label: string; value: string; color: string }) {
  return (
    <div className="border border-border p-2.5 bg-card">
      <div className="text-[9px] uppercase tracking-wider text-muted-foreground font-semibold mb-1">{label}</div>
      <div className={cn("text-lg font-semibold tabular-nums", color)}>{value}</div>
    </div>
  );
}

function QuickStat({ label, value, icon: Icon, color, tip }: { label: string; value: number; icon: React.ElementType; color?: string; tip?: string }) {
  return (
    <div className="flex items-center gap-1.5">
      <Icon className={cn("w-3 h-3", color || "text-muted-foreground")} />
      <span className={cn("text-xs font-semibold tabular-nums", color || "text-foreground")}>{value}</span>
      <span className="text-[9px] text-muted-foreground uppercase tracking-wider">{label}</span>
      {tip && <InfoTip content={tip} side="bottom" />}
    </div>
  );
}
