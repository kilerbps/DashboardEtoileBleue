/**
 * InteroperabilityModule — Plateforme d'Interopérabilité & API Ouverte
 * 
 * 5 onglets : Partenaires, Clés API, Catalogue, Export DHIS2, Monitoring
 */

import { useState, useEffect, useCallback } from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { supabase } from "@/integrations/supabase/client";
import { RefreshCw, Globe, Building2, Key, BookOpen, Database, Activity, FileText } from "lucide-react";
import { PartnersTab } from "./interoperability/PartnersTab";
import { ApiKeysTab } from "./interoperability/ApiKeysTab";
import { DataCatalogTab } from "./interoperability/DataCatalogTab";
import { DHIS2SyncModule } from "./DHIS2SyncModule";
import { MonitoringTab } from "./interoperability/MonitoringTab";
import { ApiDocsTab } from "./interoperability/ApiDocsTab";
import type { Tables } from "@/integrations/supabase/types";

type Partner = Tables<"api_partners">;
type ApiKey = Tables<"api_keys">;
type CatalogEntry = Tables<"api_data_catalog">;
type AccessLog = Tables<"api_access_logs">;

export function InteroperabilityModule() {
  const [activeTab, setActiveTab] = useState("partners");
  const [loading, setLoading] = useState(true);
  const [partners, setPartners] = useState<Partner[]>([]);
  const [apiKeys, setApiKeys] = useState<ApiKey[]>([]);
  const [catalog, setCatalog] = useState<CatalogEntry[]>([]);
  const [accessLogs, setAccessLogs] = useState<AccessLog[]>([]);

  const fetchAll = useCallback(async () => {
    setLoading(true);
    const [pRes, kRes, cRes, lRes] = await Promise.all([
      supabase.from("api_partners").select("*").order("created_at", { ascending: false }),
      supabase.from("api_keys").select("*").order("created_at", { ascending: false }),
      supabase.from("api_data_catalog").select("*").order("display_order"),
      supabase.from("api_access_logs").select("*").order("created_at", { ascending: false }).limit(100),
    ]);
    setPartners(pRes.data || []);
    setApiKeys(kRes.data || []);
    setCatalog(cRes.data || []);
    setAccessLogs(lRes.data || []);
    setLoading(false);
  }, []);

  useEffect(() => { fetchAll(); }, [fetchAll]);

  const handleNewLog = useCallback((newLog: any) => {
    setAccessLogs(prev => [newLog, ...prev].slice(0, 100));
  }, []);

  const activeKeysCount = apiKeys.filter((k: any) => k.is_active).length;

  return (
    <div className="space-y-4 p-4 h-full overflow-y-auto">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-bold text-foreground flex items-center gap-2">
            <Globe className="w-5 h-5 text-primary" />
            Interopérabilité & API
          </h2>
          <p className="text-sm text-muted-foreground mt-1">
            Plateforme d'accès aux données pour les partenaires externes et le SNIS
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant="outline" className="text-xs">
            {partners.length} partenaires · {activeKeysCount} clés actives
          </Badge>
          <Button onClick={fetchAll} variant="outline" size="sm" disabled={loading}>
            <RefreshCw className={`w-4 h-4 mr-1 ${loading ? "animate-spin" : ""}`} />
            Rafraîchir
          </Button>
        </div>
      </div>

      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList className="grid grid-cols-6 w-full">
          <TabsTrigger value="partners" className="text-xs">
            <Building2 className="w-3.5 h-3.5 mr-1 hidden sm:inline" />Partenaires
          </TabsTrigger>
          <TabsTrigger value="api-keys" className="text-xs">
            <Key className="w-3.5 h-3.5 mr-1 hidden sm:inline" />Clés API
          </TabsTrigger>
          <TabsTrigger value="catalog" className="text-xs">
            <BookOpen className="w-3.5 h-3.5 mr-1 hidden sm:inline" />Catalogue
          </TabsTrigger>
          <TabsTrigger value="dhis2" className="text-xs">
            <Database className="w-3.5 h-3.5 mr-1 hidden sm:inline" />DHIS2
          </TabsTrigger>
          <TabsTrigger value="monitoring" className="text-xs">
            <Activity className="w-3.5 h-3.5 mr-1 hidden sm:inline" />Monitoring
          </TabsTrigger>
          <TabsTrigger value="docs" className="text-xs">
            <FileText className="w-3.5 h-3.5 mr-1 hidden sm:inline" />Docs API
          </TabsTrigger>
        </TabsList>

        <TabsContent value="partners" className="mt-4">
          <PartnersTab partners={partners} onRefresh={fetchAll} />
        </TabsContent>

        <TabsContent value="api-keys" className="mt-4">
          <ApiKeysTab
            apiKeys={apiKeys}
            partners={partners}
            catalog={catalog}
            onRefresh={fetchAll}
          />
        </TabsContent>

        <TabsContent value="catalog" className="mt-4">
          <DataCatalogTab catalog={catalog} onRefresh={fetchAll} />
        </TabsContent>

        <TabsContent value="dhis2" className="mt-4">
          <DHIS2SyncModule />
        </TabsContent>

        <TabsContent value="monitoring" className="mt-4">
          <MonitoringTab
            logs={accessLogs}
            partners={partners}
            totalKeys={apiKeys.length}
            activeKeys={activeKeysCount}
            onNewLog={handleNewLog}
          />
        </TabsContent>
        <TabsContent value="docs" className="mt-4">
          <ApiDocsTab />
        </TabsContent>
      </Tabs>
    </div>
  );
}
