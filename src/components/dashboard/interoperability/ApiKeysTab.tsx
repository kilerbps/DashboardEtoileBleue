import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { Key, Plus, Copy, CheckCircle2, XCircle, AlertTriangle, Eye, EyeOff } from "lucide-react";
import { format } from "date-fns";
import { fr } from "date-fns/locale";

interface ApiKey {
  id: string;
  partner_id: string;
  key_prefix: string;
  label: string;
  environment: string;
  is_active: boolean;
  expires_at: string | null;
  last_used_at: string | null;
  rate_limit_per_minute: number;
  created_at: string;
}

interface Partner {
  id: string;
  name: string;
  is_active: boolean;
}

interface CatalogEntry {
  category_code: string;
  category_label: string;
}

interface ApiKeysTabProps {
  apiKeys: ApiKey[];
  partners: Partner[];
  catalog: CatalogEntry[];
  onRefresh: () => void;
}

const ALL_SCOPES = [
  "incidents:read", "dispatches:read", "call_stats:read", "geolocation:read",
  "structures:read", "zones_sante:read", "zones_ops:read", "units:read",
  "signalements:read", "personnel:read", "analytics:read", "dhis2:read",
  "call_queue_live:read", "field_reports:read",
];

async function sha256(message: string): Promise<string> {
  const msgBuffer = new TextEncoder().encode(message);
  const hashBuffer = await crypto.subtle.digest("SHA-256", msgBuffer);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function ApiKeysTab({ apiKeys, partners, catalog, onRefresh }: ApiKeysTabProps) {
  const [open, setOpen] = useState(false);
  const [generatedKey, setGeneratedKey] = useState<string | null>(null);
  const [form, setForm] = useState({ partner_id: "", label: "Production", environment: "live" as string, scopes: [] as string[] });
  const [saving, setSaving] = useState(false);

  const activePartners = partners.filter(p => p.is_active);

  const handleCreate = async () => {
    if (!form.partner_id) { toast.error("Sélectionnez un partenaire"); return; }
    if (form.scopes.length === 0) { toast.error("Sélectionnez au moins un scope"); return; }

    setSaving(true);
    const rawKey = `eb_${form.environment}_${crypto.randomUUID().replace(/-/g, "")}`;
    const keyHash = await sha256(rawKey);
    const keyPrefix = rawKey.substring(0, 16);

    const { data: keyData, error } = await supabase.from("api_keys").insert({
      partner_id: form.partner_id,
      key_hash: keyHash,
      key_prefix: keyPrefix,
      label: form.label,
      environment: form.environment,
    }).select("id").single();

    if (error || !keyData) {
      toast.error("Erreur : " + (error?.message || "Création impossible"));
      setSaving(false);
      return;
    }

    const scopeInserts = form.scopes.map(scope => ({
      api_key_id: keyData.id,
      scope,
    }));
    await supabase.from("api_key_scopes").insert(scopeInserts);

    setSaving(false);
    setGeneratedKey(rawKey);
    toast.success("Clé API générée avec succès");
    onRefresh();
  };

  const toggleActive = async (id: string, current: boolean) => {
    await supabase.from("api_keys").update({ is_active: !current }).eq("id", id);
    onRefresh();
    toast.success(current ? "Clé désactivée" : "Clé réactivée");
  };

  const toggleScope = (scope: string) => {
    setForm(f => ({
      ...f,
      scopes: f.scopes.includes(scope) ? f.scopes.filter(s => s !== scope) : [...f.scopes, scope],
    }));
  };

  const copyKey = (key: string) => {
    navigator.clipboard.writeText(key);
    toast.success("Clé copiée dans le presse-papier");
  };

  return (
    <>
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm flex items-center justify-between">
            <span className="flex items-center gap-2"><Key className="w-4 h-4" />Clés API</span>
            <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (!o) { setGeneratedKey(null); setForm({ partner_id: "", label: "Production", environment: "live", scopes: [] }); } }}>
              <DialogTrigger asChild>
                <Button size="sm" disabled={activePartners.length === 0}>
                  <Plus className="w-4 h-4 mr-1" />Générer une clé
                </Button>
              </DialogTrigger>
              <DialogContent className="max-w-lg">
                <DialogHeader><DialogTitle>{generatedKey ? "🔑 Clé API générée" : "Nouvelle clé API"}</DialogTitle></DialogHeader>

                {generatedKey ? (
                  <div className="space-y-4">
                    <div className="bg-destructive/10 border border-destructive/30 rounded-lg p-3">
                      <div className="flex items-center gap-2 text-destructive text-sm font-medium mb-2">
                        <AlertTriangle className="w-4 h-4" />
                        Copiez cette clé maintenant — elle ne sera plus jamais affichée !
                      </div>
                    </div>
                    <div className="bg-muted rounded-lg p-3 font-mono text-xs break-all flex items-center gap-2">
                      <span className="flex-1">{generatedKey}</span>
                      <Button size="sm" variant="ghost" onClick={() => copyKey(generatedKey)}>
                        <Copy className="w-4 h-4" />
                      </Button>
                    </div>
                    <Button onClick={() => { setOpen(false); setGeneratedKey(null); }} className="w-full">Fermer</Button>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div>
                      <Label>Partenaire *</Label>
                      <Select value={form.partner_id} onValueChange={v => setForm(f => ({ ...f, partner_id: v }))}>
                        <SelectTrigger><SelectValue placeholder="Sélectionner..." /></SelectTrigger>
                        <SelectContent>
                          {activePartners.map(p => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    </div>
                    <div><Label>Libellé</Label><Input value={form.label} onChange={e => setForm(f => ({ ...f, label: e.target.value }))} /></div>
                    <div>
                      <Label>Environnement</Label>
                      <Select value={form.environment} onValueChange={v => setForm(f => ({ ...f, environment: v }))}>
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="live">🟢 Production (live)</SelectItem>
                          <SelectItem value="test">🟡 Test</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div>
                      <Label className="mb-2 block">Scopes (données accessibles) *</Label>
                      <div className="grid grid-cols-2 gap-2 max-h-48 overflow-y-auto">
                        {ALL_SCOPES.map(scope => {
                          const catCode = scope.replace(":read", "");
                          const catLabel = catalog.find(c => c.category_code === catCode)?.category_label || catCode;
                          return (
                            <label key={scope} className="flex items-center gap-2 text-xs cursor-pointer p-1.5 rounded hover:bg-muted">
                              <Checkbox checked={form.scopes.includes(scope)} onCheckedChange={() => toggleScope(scope)} />
                              {catLabel}
                            </label>
                          );
                        })}
                      </div>
                      <Button variant="ghost" size="sm" className="mt-1 text-xs" onClick={() => setForm(f => ({ ...f, scopes: f.scopes.length === ALL_SCOPES.length ? [] : [...ALL_SCOPES] }))}>
                        {form.scopes.length === ALL_SCOPES.length ? "Tout désélectionner" : "Tout sélectionner"}
                      </Button>
                    </div>
                    <Button onClick={handleCreate} disabled={saving} className="w-full">{saving ? "Génération..." : "Générer la clé API"}</Button>
                  </div>
                )}
              </DialogContent>
            </Dialog>
          </CardTitle>
        </CardHeader>
        <CardContent>
          {apiKeys.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground">
              <Key className="w-8 h-8 mx-auto mb-2 opacity-50" />
              <p>Aucune clé API générée</p>
              <p className="text-xs mt-1">{activePartners.length === 0 ? "Créez d'abord un partenaire" : "Générez une clé pour donner accès à l'API"}</p>
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Préfixe</TableHead>
                  <TableHead>Partenaire</TableHead>
                  <TableHead>Label</TableHead>
                  <TableHead>Env.</TableHead>
                  <TableHead>Limite</TableHead>
                  <TableHead>Dernier usage</TableHead>
                  <TableHead>Statut</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {apiKeys.map(k => (
                  <TableRow key={k.id}>
                    <TableCell className="font-mono text-xs">{k.key_prefix}...</TableCell>
                    <TableCell className="text-xs">{partners.find(p => p.id === k.partner_id)?.name || "—"}</TableCell>
                    <TableCell>{k.label}</TableCell>
                    <TableCell>
                      <Badge variant="outline" className={k.environment === "live" ? "border-green-500/30 text-green-400" : "border-yellow-500/30 text-yellow-400"}>
                        {k.environment}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-xs">{k.rate_limit_per_minute}/min</TableCell>
                    <TableCell className="text-xs">{k.last_used_at ? format(new Date(k.last_used_at), "dd/MM HH:mm") : "Jamais"}</TableCell>
                    <TableCell>
                      {k.is_active
                        ? <Badge className="bg-green-500/20 text-green-400 border-green-500/30"><CheckCircle2 className="w-3 h-3 mr-1" />Actif</Badge>
                        : <Badge variant="destructive"><XCircle className="w-3 h-3 mr-1" />Révoqué</Badge>}
                    </TableCell>
                    <TableCell className="text-right">
                      <Button size="sm" variant="ghost" onClick={() => toggleActive(k.id, k.is_active)}>
                        {k.is_active ? "Révoquer" : "Réactiver"}
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </>
  );
}
