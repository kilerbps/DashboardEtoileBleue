import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { BookOpen, Database, MapPin, Phone, Truck, Building2, Users, Shield, BarChart3, Activity, FileText, Clock, Mic, ArrowLeftRight, Ban, HeartPulse, PhoneOff } from "lucide-react";

interface CatalogEntry {
  id: string;
  category_code: string;
  category_label: string;
  description: string | null;
  source_table: string;
  available_fields: any;
  is_active: boolean;
  display_order: number;
}

interface DataCatalogTabProps {
  catalog: CatalogEntry[];
  onRefresh: () => void;
}

const CATEGORY_ICONS: Record<string, React.ElementType> = {
  incidents: Activity,
  dispatches: Truck,
  call_stats: Phone,
  geolocation: MapPin,
  structures: Building2,
  zones_sante: Database,
  zones_ops: MapPin,
  units: Truck,
  signalements: Shield,
  personnel: Users,
  analytics: BarChart3,
  dhis2: Database,
  call_queue_live: Clock,
  field_reports: FileText,
  call_recordings: Mic,
  call_transcriptions: FileText,
  call_transfers: ArrowLeftRight,
  blocked_users: Ban,
  sos_responses: HeartPulse,
  call_rejections: PhoneOff,
};

export function DataCatalogTab({ catalog, onRefresh }: DataCatalogTabProps) {
  const toggleCategory = async (id: string, current: boolean) => {
    await supabase.from("api_data_catalog").update({ is_active: !current }).eq("id", id);
    onRefresh();
    toast.success(!current ? "Catégorie activée" : "Catégorie désactivée");
  };

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-sm flex items-center gap-2">
          <BookOpen className="w-4 h-4" />
          Catalogue de Données API
          <Badge variant="secondary" className="ml-auto">{catalog.filter(c => c.is_active).length} actives / {catalog.length}</Badge>
        </CardTitle>
      </CardHeader>
      <CardContent>
        <div className="grid gap-3 md:grid-cols-2">
          {catalog.map(cat => {
            const Icon = CATEGORY_ICONS[cat.category_code] || Database;
            const fields: string[] = typeof cat.available_fields === "string" ? JSON.parse(cat.available_fields) : (cat.available_fields || []);

            return (
              <div
                key={cat.id}
                className={`rounded-lg border p-3 transition-all ${cat.is_active ? "border-primary/30 bg-primary/5" : "border-muted opacity-60"}`}
              >
                <div className="flex items-start justify-between mb-2">
                  <div className="flex items-center gap-2">
                    <Icon className="w-4 h-4 text-primary" />
                    <span className="text-sm font-medium text-foreground">{cat.category_label}</span>
                  </div>
                  <Switch checked={cat.is_active} onCheckedChange={() => toggleCategory(cat.id, cat.is_active)} />
                </div>
                <p className="text-xs text-muted-foreground mb-2">{cat.description}</p>
                <div className="flex items-center gap-2 text-[10px] text-muted-foreground">
                  <Badge variant="outline" className="text-[10px] px-1.5 py-0">{cat.source_table}</Badge>
                  <span>{fields.length} champs</span>
                </div>
                <div className="mt-2 flex flex-wrap gap-1">
                  {fields.slice(0, 6).map(f => (
                    <Badge key={f} variant="secondary" className="text-[9px] px-1 py-0 font-mono">{f}</Badge>
                  ))}
                  {fields.length > 6 && <Badge variant="secondary" className="text-[9px] px-1 py-0">+{fields.length - 6}</Badge>}
                </div>
              </div>
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
}
