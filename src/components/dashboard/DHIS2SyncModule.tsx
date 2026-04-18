/**
 * DHIS2SyncModule — Module de suivi de l'interopérabilité SNIS/DHIS2
 *
 * Affiche l'historique des exports, permet l'export manuel,
 * et gère les mappings org units / data elements avec CRUD complet.
 */

import { useState, useEffect, useCallback } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import {
  RefreshCw, Upload, CheckCircle2, XCircle, Clock, AlertTriangle,
  Database, ArrowUpDown, FileText, Activity, Plus, Trash2,
} from "lucide-react";
import { format } from "date-fns";
import { fr } from "date-fns/locale";

interface ExportLog {
  id: string;
  period: string;
  org_unit_name: string | null;
  export_type: string;
  status: string;
  values_sent: number;
  values_imported: number;
  values_ignored: number;
  values_updated: number;
  error_message: string | null;
  exported_by: string | null;
  started_at: string;
  completed_at: string | null;
  created_at: string;
}

interface OrgMapping {
  id: string;
  pabx_commune: string;
  pabx_zone_sante: string | null;
  dhis2_org_unit_uid: string;
  dhis2_org_unit_name: string | null;
  level: number;
}

interface DataElementMapping {
  id: string;
  pabx_indicator_code: string;
  pabx_indicator_label: string | null;
  dhis2_data_element_uid: string;
  dhis2_category_combo_uid: string | null;
  aggregation_type: string;
  source_table: string;
  is_active: boolean;
}

export function DHIS2SyncModule() {
  const [logs, setLogs] = useState<ExportLog[]>([]);
  const [orgMappings, setOrgMappings] = useState<OrgMapping[]>([]);
  const [deMappings, setDeMappings] = useState<DataElementMapping[]>([]);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [activeTab, setActiveTab] = useState("overview");

  // Org mapping form
  const [orgDialogOpen, setOrgDialogOpen] = useState(false);
  const [orgForm, setOrgForm] = useState({ pabx_commune: "", pabx_zone_sante: "", dhis2_org_unit_uid: "", dhis2_org_unit_name: "", level: "4" });

  // Data element mapping form
  const [deDialogOpen, setDeDialogOpen] = useState(false);
  const [deForm, setDeForm] = useState({ pabx_indicator_code: "", pabx_indicator_label: "", dhis2_data_element_uid: "", dhis2_category_combo_uid: "", aggregation_type: "COUNT", source_table: "incidents" });

  const fetchData = useCallback(async () => {
    setLoading(true);
    const [logsRes, orgRes, deRes] = await Promise.all([
      supabase.from("dhis2_export_log").select("*").order("created_at", { ascending: false }).limit(50),
      supabase.from("dhis2_org_unit_mapping").select("*").order("pabx_commune"),
      supabase.from("dhis2_data_element_mapping").select("*").order("pabx_indicator_code"),
    ]);
    setLogs((logsRes.data as ExportLog[]) || []);
    setOrgMappings((orgRes.data as OrgMapping[]) || []);
    setDeMappings((deRes.data as DataElementMapping[]) || []);
    setLoading(false);
  }, []);

  useEffect(() => { fetchData(); }, [fetchData]);

  const handleExport = async (exportType: "aggregate" | "tracker", dryRun: boolean) => {
    setExporting(true);
    try {
      const funcName = exportType === "aggregate" ? "dhis2-export" : "dhis2-tracker-export";
      const { data, error } = await supabase.functions.invoke(funcName, {
        body: { dry_run: dryRun },
      });
      if (error) throw error;
      if (dryRun) {
        toast.success(`Simulation terminée : ${data.total_data_values || data.incidents_processed || 0} valeurs préparées`);
      } else {
        toast.success("Export envoyé vers le DHIS2");
      }
      fetchData();
    } catch (err: any) {
      toast.error(`Erreur d'export : ${err.message}`);
    } finally {
      setExporting(false);
    }
  };

  // CRUD: Add org mapping
  const handleAddOrgMapping = async () => {
    if (!orgForm.pabx_commune.trim() || !orgForm.dhis2_org_unit_uid.trim()) {
      toast.error("Commune et UID DHIS2 sont requis");
      return;
    }
    const { error } = await supabase.from("dhis2_org_unit_mapping").insert({
      pabx_commune: orgForm.pabx_commune.trim(),
      pabx_zone_sante: orgForm.pabx_zone_sante.trim() || null,
      dhis2_org_unit_uid: orgForm.dhis2_org_unit_uid.trim(),
      dhis2_org_unit_name: orgForm.dhis2_org_unit_name.trim() || null,
      level: parseInt(orgForm.level) || 4,
    });
    if (error) { toast.error("Erreur : " + error.message); return; }
    toast.success("Mapping ajouté");
    setOrgDialogOpen(false);
    setOrgForm({ pabx_commune: "", pabx_zone_sante: "", dhis2_org_unit_uid: "", dhis2_org_unit_name: "", level: "4" });
    fetchData();
  };

  const handleDeleteOrgMapping = async (id: string) => {
    const { error } = await supabase.from("dhis2_org_unit_mapping").delete().eq("id", id);
    if (error) { toast.error("Erreur : " + error.message); return; }
    toast.success("Mapping supprimé");
    fetchData();
  };

  // CRUD: Add data element mapping
  const handleAddDeMapping = async () => {
    if (!deForm.pabx_indicator_code.trim() || !deForm.dhis2_data_element_uid.trim()) {
      toast.error("Code indicateur et UID DHIS2 sont requis");
      return;
    }
    const { error } = await supabase.from("dhis2_data_element_mapping").insert({
      pabx_indicator_code: deForm.pabx_indicator_code.trim(),
      pabx_indicator_label: deForm.pabx_indicator_label.trim() || null,
      dhis2_data_element_uid: deForm.dhis2_data_element_uid.trim(),
      dhis2_category_combo_uid: deForm.dhis2_category_combo_uid.trim() || null,
      aggregation_type: deForm.aggregation_type,
      source_table: deForm.source_table,
    });
    if (error) { toast.error("Erreur : " + error.message); return; }
    toast.success("Indicateur ajouté");
    setDeDialogOpen(false);
    setDeForm({ pabx_indicator_code: "", pabx_indicator_label: "", dhis2_data_element_uid: "", dhis2_category_combo_uid: "", aggregation_type: "COUNT", source_table: "incidents" });
    fetchData();
  };

  const handleToggleDeMapping = async (id: string, current: boolean) => {
    await supabase.from("dhis2_data_element_mapping").update({ is_active: !current }).eq("id", id);
    fetchData();
  };

  const handleDeleteDeMapping = async (id: string) => {
    const { error } = await supabase.from("dhis2_data_element_mapping").delete().eq("id", id);
    if (error) { toast.error("Erreur : " + error.message); return; }
    toast.success("Indicateur supprimé");
    fetchData();
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case "success": return <Badge className="bg-green-500/20 text-green-400 border-green-500/30"><CheckCircle2 className="w-3 h-3 mr-1" />Succès</Badge>;
      case "error": return <Badge variant="destructive"><XCircle className="w-3 h-3 mr-1" />Erreur</Badge>;
      case "dry_run": return <Badge className="bg-blue-500/20 text-blue-400 border-blue-500/30"><FileText className="w-3 h-3 mr-1" />Simulation</Badge>;
      case "pending": return <Badge className="bg-yellow-500/20 text-yellow-400 border-yellow-500/30"><Clock className="w-3 h-3 mr-1" />En cours</Badge>;
      default: return <Badge variant="secondary">{status}</Badge>;
    }
  };

  const lastSuccess = logs.find(l => l.status === "success");
  const lastError = logs.find(l => l.status === "error");
  const totalExports = logs.filter(l => l.status === "success").length;
  const totalValues = logs.filter(l => l.status === "success").reduce((s, l) => s + l.values_imported + l.values_updated, 0);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-bold text-foreground flex items-center gap-2">
            <Database className="w-5 h-5 text-primary" />
            SNIS / DHIS2
          </h2>
        </div>
        <Button onClick={fetchData} variant="outline" size="sm" disabled={loading}>
          <RefreshCw className={`w-4 h-4 mr-1 ${loading ? "animate-spin" : ""}`} />
          Rafraîchir
        </Button>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Card><CardContent className="p-4">
          <div className="text-2xl font-bold text-foreground">{orgMappings.length}</div>
          <div className="text-xs text-muted-foreground">Zones mappées</div>
        </CardContent></Card>
        <Card><CardContent className="p-4">
          <div className="text-2xl font-bold text-foreground">{deMappings.filter(d => d.is_active).length}</div>
          <div className="text-xs text-muted-foreground">Indicateurs actifs</div>
        </CardContent></Card>
        <Card><CardContent className="p-4">
          <div className="text-2xl font-bold text-foreground">{totalExports}</div>
          <div className="text-xs text-muted-foreground">Exports réussis</div>
        </CardContent></Card>
        <Card><CardContent className="p-4">
          <div className="text-2xl font-bold text-foreground">{totalValues}</div>
          <div className="text-xs text-muted-foreground">Valeurs transmises</div>
        </CardContent></Card>
      </div>

      {/* Status Banners */}
      {lastError && !lastSuccess && (
        <Card className="border-destructive/50 bg-destructive/5">
          <CardContent className="p-3 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-destructive" />
            <span className="text-sm text-destructive">Dernier export en erreur : {lastError.error_message}</span>
          </CardContent>
        </Card>
      )}
      {lastSuccess && (
        <Card className="border-green-500/30 bg-green-500/5">
          <CardContent className="p-3 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-green-500" />
            <span className="text-sm text-green-400">
              Dernière synchro réussie : {format(new Date(lastSuccess.created_at), "dd MMM yyyy HH:mm", { locale: fr })}
              {" — "}{lastSuccess.values_imported + lastSuccess.values_updated} valeurs
            </span>
          </CardContent>
        </Card>
      )}

      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList className="grid grid-cols-4 w-full">
          <TabsTrigger value="overview">Exports</TabsTrigger>
          <TabsTrigger value="org-mapping">Org. Units</TabsTrigger>
          <TabsTrigger value="indicators">Indicateurs</TabsTrigger>
          <TabsTrigger value="actions">Actions</TabsTrigger>
        </TabsList>

        {/* Export Logs */}
        <TabsContent value="overview" className="mt-4">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-sm">Historique des exports</CardTitle>
            </CardHeader>
            <CardContent>
              {logs.length === 0 ? (
                <div className="text-center py-8 text-muted-foreground">
                  <Activity className="w-8 h-8 mx-auto mb-2 opacity-50" />
                  <p>Aucun export effectué</p>
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Date</TableHead>
                      <TableHead>Période</TableHead>
                      <TableHead>Type</TableHead>
                      <TableHead>Statut</TableHead>
                      <TableHead className="text-right">Valeurs</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {logs.map(log => (
                      <TableRow key={log.id}>
                        <TableCell className="text-xs">{format(new Date(log.created_at), "dd/MM/yy HH:mm")}</TableCell>
                        <TableCell className="font-mono text-xs">{log.period}</TableCell>
                        <TableCell><Badge variant="outline" className="text-xs">{log.export_type === "aggregate" ? "Agrégé" : "Tracker"}</Badge></TableCell>
                        <TableCell>{getStatusBadge(log.status)}</TableCell>
                        <TableCell className="text-right text-xs">
                          {log.values_sent} env. / {log.values_imported} imp.
                          {log.error_message && <div className="text-destructive text-[10px] mt-1 max-w-[200px] truncate" title={log.error_message}>{log.error_message}</div>}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* Org Unit Mappings with CRUD */}
        <TabsContent value="org-mapping" className="mt-4">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-sm flex items-center justify-between">
                <span>Mapping Communes → DHIS2 Organisation Units</span>
                <div className="flex items-center gap-2">
                  <Badge variant="secondary">{orgMappings.length} mappings</Badge>
                  <Dialog open={orgDialogOpen} onOpenChange={setOrgDialogOpen}>
                    <DialogTrigger asChild>
                      <Button size="sm"><Plus className="w-4 h-4 mr-1" />Ajouter</Button>
                    </DialogTrigger>
                    <DialogContent>
                      <DialogHeader><DialogTitle>Ajouter un mapping Org Unit</DialogTitle></DialogHeader>
                      <div className="space-y-3">
                        <div><Label>Commune PABX *</Label><Input value={orgForm.pabx_commune} onChange={e => setOrgForm(f => ({ ...f, pabx_commune: e.target.value }))} placeholder="Ex: Lingwala" /></div>
                        <div><Label>Zone de Santé</Label><Input value={orgForm.pabx_zone_sante} onChange={e => setOrgForm(f => ({ ...f, pabx_zone_sante: e.target.value }))} placeholder="Ex: Lingwala" /></div>
                        <div><Label>UID DHIS2 Org Unit *</Label><Input value={orgForm.dhis2_org_unit_uid} onChange={e => setOrgForm(f => ({ ...f, dhis2_org_unit_uid: e.target.value }))} placeholder="Ex: aB3cDeFgHiJ" /></div>
                        <div><Label>Nom DHIS2</Label><Input value={orgForm.dhis2_org_unit_name} onChange={e => setOrgForm(f => ({ ...f, dhis2_org_unit_name: e.target.value }))} placeholder="Ex: CS Lingwala" /></div>
                        <div><Label>Niveau hiérarchique</Label><Input type="number" value={orgForm.level} onChange={e => setOrgForm(f => ({ ...f, level: e.target.value }))} /></div>
                        <Button onClick={handleAddOrgMapping} className="w-full">Ajouter le mapping</Button>
                      </div>
                    </DialogContent>
                  </Dialog>
                </div>
              </CardTitle>
            </CardHeader>
            <CardContent>
              {orgMappings.length === 0 ? (
                <div className="text-center py-8 text-muted-foreground">
                  <Database className="w-8 h-8 mx-auto mb-2 opacity-50" />
                  <p>Aucun mapping configuré</p>
                  <p className="text-xs mt-1">Ajoutez un mapping pour relier les communes PABX aux UID DHIS2</p>
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Commune PABX</TableHead>
                      <TableHead>Zone de Santé</TableHead>
                      <TableHead>UID DHIS2</TableHead>
                      <TableHead>Nom DHIS2</TableHead>
                      <TableHead>Niveau</TableHead>
                      <TableHead className="text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {orgMappings.map(m => (
                      <TableRow key={m.id}>
                        <TableCell className="font-medium">{m.pabx_commune}</TableCell>
                        <TableCell>{m.pabx_zone_sante || "—"}</TableCell>
                        <TableCell className="font-mono text-xs">{m.dhis2_org_unit_uid}</TableCell>
                        <TableCell>{m.dhis2_org_unit_name || "—"}</TableCell>
                        <TableCell>{m.level}</TableCell>
                        <TableCell className="text-right">
                          <Button size="sm" variant="ghost" onClick={() => handleDeleteOrgMapping(m.id)}>
                            <Trash2 className="w-4 h-4 text-destructive" />
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* Data Element Mappings with CRUD */}
        <TabsContent value="indicators" className="mt-4">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-sm flex items-center justify-between">
                <span>Indicateurs PABX → Data Elements DHIS2</span>
                <div className="flex items-center gap-2">
                  <Badge variant="secondary">{deMappings.filter(d => d.is_active).length} actifs</Badge>
                  <Dialog open={deDialogOpen} onOpenChange={setDeDialogOpen}>
                    <DialogTrigger asChild>
                      <Button size="sm"><Plus className="w-4 h-4 mr-1" />Ajouter</Button>
                    </DialogTrigger>
                    <DialogContent>
                      <DialogHeader><DialogTitle>Ajouter un indicateur DHIS2</DialogTitle></DialogHeader>
                      <div className="space-y-3">
                        <div><Label>Code indicateur PABX *</Label><Input value={deForm.pabx_indicator_code} onChange={e => setDeForm(f => ({ ...f, pabx_indicator_code: e.target.value }))} placeholder="Ex: NB_INCIDENTS_TOTAL" /></div>
                        <div><Label>Label</Label><Input value={deForm.pabx_indicator_label} onChange={e => setDeForm(f => ({ ...f, pabx_indicator_label: e.target.value }))} placeholder="Ex: Nombre total d'incidents" /></div>
                        <div><Label>UID Data Element DHIS2 *</Label><Input value={deForm.dhis2_data_element_uid} onChange={e => setDeForm(f => ({ ...f, dhis2_data_element_uid: e.target.value }))} placeholder="Ex: xYzAbCdEfGh" /></div>
                        <div><Label>UID Category Combo (optionnel)</Label><Input value={deForm.dhis2_category_combo_uid} onChange={e => setDeForm(f => ({ ...f, dhis2_category_combo_uid: e.target.value }))} /></div>
                        <div><Label>Type d'agrégation</Label>
                          <Select value={deForm.aggregation_type} onValueChange={v => setDeForm(f => ({ ...f, aggregation_type: v }))}>
                            <SelectTrigger><SelectValue /></SelectTrigger>
                            <SelectContent>
                              <SelectItem value="COUNT">COUNT</SelectItem>
                              <SelectItem value="SUM">SUM</SelectItem>
                              <SelectItem value="AVG">AVG</SelectItem>
                              <SelectItem value="PERCENT">PERCENT</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                        <div><Label>Table source</Label>
                          <Select value={deForm.source_table} onValueChange={v => setDeForm(f => ({ ...f, source_table: v }))}>
                            <SelectTrigger><SelectValue /></SelectTrigger>
                            <SelectContent>
                              <SelectItem value="incidents">incidents</SelectItem>
                              <SelectItem value="call_history">call_history</SelectItem>
                              <SelectItem value="dispatches">dispatches</SelectItem>
                              <SelectItem value="signalements">signalements</SelectItem>
                              <SelectItem value="health_structures">health_structures</SelectItem>
                              <SelectItem value="call_queue">call_queue</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                        <Button onClick={handleAddDeMapping} className="w-full">Ajouter l'indicateur</Button>
                      </div>
                    </DialogContent>
                  </Dialog>
                </div>
              </CardTitle>
            </CardHeader>
            <CardContent>
              {deMappings.length === 0 ? (
                <div className="text-center py-8 text-muted-foreground">
                  <ArrowUpDown className="w-8 h-8 mx-auto mb-2 opacity-50" />
                  <p>Aucun indicateur mappé</p>
                  <p className="text-xs mt-1">Ajoutez des indicateurs pour mapper les données PABX vers les UID DHIS2</p>
                </div>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Code PABX</TableHead>
                      <TableHead>Label</TableHead>
                      <TableHead>UID DHIS2</TableHead>
                      <TableHead>Agrégation</TableHead>
                      <TableHead>Source</TableHead>
                      <TableHead>Actif</TableHead>
                      <TableHead className="text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {deMappings.map(m => (
                      <TableRow key={m.id}>
                        <TableCell className="font-mono text-xs">{m.pabx_indicator_code}</TableCell>
                        <TableCell>{m.pabx_indicator_label || "—"}</TableCell>
                        <TableCell className="font-mono text-xs">{m.dhis2_data_element_uid}</TableCell>
                        <TableCell>{m.aggregation_type}</TableCell>
                        <TableCell>{m.source_table}</TableCell>
                        <TableCell>
                          <Switch checked={m.is_active} onCheckedChange={() => handleToggleDeMapping(m.id, m.is_active)} />
                        </TableCell>
                        <TableCell className="text-right">
                          <Button size="sm" variant="ghost" onClick={() => handleDeleteDeMapping(m.id)}>
                            <Trash2 className="w-4 h-4 text-destructive" />
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* Actions */}
        <TabsContent value="actions" className="mt-4">
          <div className="grid gap-4 md:grid-cols-2">
            <Card>
              <CardHeader><CardTitle className="text-sm">Export Agrégé (Données mensuelles)</CardTitle></CardHeader>
              <CardContent className="space-y-3">
                <p className="text-xs text-muted-foreground">
                  Agrège les incidents, appels, dispatches et signalements par commune et par mois,
                  puis les envoie au format DataValueSet vers le DHIS2.
                </p>
                <div className="flex gap-2">
                  <Button size="sm" variant="outline" onClick={() => handleExport("aggregate", true)} disabled={exporting}>
                    <FileText className="w-4 h-4 mr-1" />Simulation
                  </Button>
                  <Button size="sm" onClick={() => handleExport("aggregate", false)} disabled={exporting || orgMappings.length === 0}>
                    <Upload className="w-4 h-4 mr-1" />Exporter vers DHIS2
                  </Button>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader><CardTitle className="text-sm">Export Tracker (Incidents critiques)</CardTitle></CardHeader>
              <CardContent className="space-y-3">
                <p className="text-xs text-muted-foreground">
                  Envoie les incidents de priorité critique comme Tracked Entities vers le DHIS2 Tracker,
                  pour la surveillance épidémiologique et le suivi individuel.
                </p>
                <div className="flex gap-2">
                  <Button size="sm" variant="outline" onClick={() => handleExport("tracker", true)} disabled={exporting}>
                    <FileText className="w-4 h-4 mr-1" />Simulation
                  </Button>
                  <Button size="sm" onClick={() => handleExport("tracker", false)} disabled={exporting || orgMappings.length === 0}>
                    <Upload className="w-4 h-4 mr-1" />Exporter vers Tracker
                  </Button>
                </div>
              </CardContent>
            </Card>
          </div>

          <Card className="mt-4">
            <CardHeader><CardTitle className="text-sm">Configuration requise</CardTitle></CardHeader>
            <CardContent>
              <div className="space-y-2 text-xs text-muted-foreground">
                <p>Pour activer les exports réels vers le DHIS2, configurez les secrets suivants dans le backend :</p>
                <ul className="list-disc list-inside space-y-1">
                  <li><code className="text-primary">DHIS2_BASE_URL</code> — URL de l'instance DHIS2 (ex: https://dhis2.sante.gouv.cd)</li>
                  <li><code className="text-primary">DHIS2_USERNAME</code> — Utilisateur API DHIS2</li>
                  <li><code className="text-primary">DHIS2_PASSWORD</code> — Mot de passe API DHIS2</li>
                  <li><code className="text-primary">DHIS2_TRACKER_URL</code> — (optionnel) URL séparée pour le Tracker</li>
                </ul>
                <p className="mt-2">Les mappings d'unités organisationnelles et d'indicateurs doivent correspondre aux UID configurés dans votre instance DHIS2.</p>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
