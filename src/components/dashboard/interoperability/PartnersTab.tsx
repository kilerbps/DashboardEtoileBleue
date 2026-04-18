import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { Plus, Building2, CheckCircle2, XCircle, Pencil } from "lucide-react";
import { format } from "date-fns";
import { fr } from "date-fns/locale";

interface Partner {
  id: string;
  name: string;
  organization_type: string;
  contact_name: string | null;
  contact_email: string | null;
  contact_phone: string | null;
  description: string | null;
  is_active: boolean;
  created_at: string;
}

interface PartnersTabProps {
  partners: Partner[];
  onRefresh: () => void;
}

const ORG_TYPES: Record<string, string> = {
  ministere: "Ministère",
  ong: "ONG",
  hopital: "Hôpital",
  recherche: "Recherche",
  autre: "Autre",
};

export function PartnersTab({ partners, onRefresh }: PartnersTabProps) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: "", organization_type: "autre", contact_name: "", contact_email: "", contact_phone: "", description: "" });
  const [saving, setSaving] = useState(false);

  const handleCreate = async () => {
    if (!form.name.trim()) { toast.error("Le nom est requis"); return; }
    setSaving(true);
    const { error } = await supabase.from("api_partners").insert({
      name: form.name,
      organization_type: form.organization_type,
      contact_name: form.contact_name || null,
      contact_email: form.contact_email || null,
      contact_phone: form.contact_phone || null,
      description: form.description || null,
    });
    setSaving(false);
    if (error) { toast.error("Erreur : " + error.message); return; }
    toast.success("Partenaire créé");
    setOpen(false);
    setForm({ name: "", organization_type: "autre", contact_name: "", contact_email: "", contact_phone: "", description: "" });
    onRefresh();
  };

  const toggleActive = async (id: string, current: boolean) => {
    await supabase.from("api_partners").update({ is_active: !current }).eq("id", id);
    onRefresh();
  };

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-sm flex items-center justify-between">
          <span className="flex items-center gap-2">
            <Building2 className="w-4 h-4" />
            Organisations Partenaires
          </span>
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild>
              <Button size="sm"><Plus className="w-4 h-4 mr-1" />Nouveau Partenaire</Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader><DialogTitle>Ajouter un partenaire</DialogTitle></DialogHeader>
              <div className="space-y-3">
                <div><Label>Nom de l'organisation *</Label><Input value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} /></div>
                <div><Label>Type</Label>
                  <Select value={form.organization_type} onValueChange={v => setForm(f => ({ ...f, organization_type: v }))}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {Object.entries(ORG_TYPES).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <div><Label>Personne de contact</Label><Input value={form.contact_name} onChange={e => setForm(f => ({ ...f, contact_name: e.target.value }))} /></div>
                <div><Label>Email</Label><Input type="email" value={form.contact_email} onChange={e => setForm(f => ({ ...f, contact_email: e.target.value }))} /></div>
                <div><Label>Téléphone</Label><Input value={form.contact_phone} onChange={e => setForm(f => ({ ...f, contact_phone: e.target.value }))} /></div>
                <div><Label>Description</Label><Textarea value={form.description} onChange={e => setForm(f => ({ ...f, description: e.target.value }))} /></div>
                <Button onClick={handleCreate} disabled={saving} className="w-full">{saving ? "Création..." : "Créer le partenaire"}</Button>
              </div>
            </DialogContent>
          </Dialog>
        </CardTitle>
      </CardHeader>
      <CardContent>
        {partners.length === 0 ? (
          <div className="text-center py-8 text-muted-foreground">
            <Building2 className="w-8 h-8 mx-auto mb-2 opacity-50" />
            <p>Aucun partenaire enregistré</p>
            <p className="text-xs mt-1">Ajoutez une organisation pour commencer à générer des clés API</p>
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Organisation</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Contact</TableHead>
                <TableHead>Créé le</TableHead>
                <TableHead>Statut</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {partners.map(p => (
                <TableRow key={p.id}>
                  <TableCell className="font-medium">{p.name}</TableCell>
                  <TableCell><Badge variant="outline">{ORG_TYPES[p.organization_type] || p.organization_type}</Badge></TableCell>
                  <TableCell className="text-xs">{p.contact_name || "—"}<br />{p.contact_email || ""}</TableCell>
                  <TableCell className="text-xs">{format(new Date(p.created_at), "dd MMM yyyy", { locale: fr })}</TableCell>
                  <TableCell>
                    {p.is_active
                      ? <Badge className="bg-green-500/20 text-green-400 border-green-500/30"><CheckCircle2 className="w-3 h-3 mr-1" />Actif</Badge>
                      : <Badge variant="secondary"><XCircle className="w-3 h-3 mr-1" />Inactif</Badge>}
                  </TableCell>
                  <TableCell className="text-right">
                    <Button size="sm" variant="ghost" onClick={() => toggleActive(p.id, p.is_active)}>
                      {p.is_active ? "Désactiver" : "Activer"}
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}
