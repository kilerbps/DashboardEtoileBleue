import { useEffect } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Activity } from "lucide-react";
import { format } from "date-fns";
import { supabase } from "@/integrations/supabase/client";

interface AccessLog {
  id: string;
  api_key_id: string | null;
  partner_id: string | null;
  endpoint: string;
  method: string;
  status_code: number;
  response_time_ms: number | null;
  records_returned: number | null;
  ip_address: string | null;
  created_at: string;
}

interface Partner {
  id: string;
  name: string;
}

interface MonitoringTabProps {
  logs: AccessLog[];
  partners: Partner[];
  totalKeys: number;
  activeKeys: number;
  onNewLog?: (log: AccessLog) => void;
}

export function MonitoringTab({ logs, partners, totalKeys, activeKeys, onNewLog }: MonitoringTabProps) {
  const partnerMap = Object.fromEntries(partners.map(p => [p.id, p.name]));
  const last24h = logs.filter(l => new Date(l.created_at) > new Date(Date.now() - 86400000));
  const errorCount = last24h.filter(l => l.status_code >= 400).length;
  const avgResponseTime = last24h.length > 0
    ? Math.round(last24h.reduce((s, l) => s + (l.response_time_ms || 0), 0) / last24h.length)
    : 0;

  // Realtime subscription for new logs
  useEffect(() => {
    const channel = supabase
      .channel('api-access-logs-realtime')
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'api_access_logs' },
        (payload) => {
          if (onNewLog && payload.new) {
            onNewLog(payload.new as AccessLog);
          }
        }
      )
      .subscribe();

    return () => { supabase.removeChannel(channel); };
  }, [onNewLog]);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Card><CardContent className="p-4">
          <div className="text-2xl font-bold text-foreground">{last24h.length}</div>
          <div className="text-xs text-muted-foreground">Requêtes (24h)</div>
        </CardContent></Card>
        <Card><CardContent className="p-4">
          <div className="text-2xl font-bold text-foreground">{avgResponseTime}ms</div>
          <div className="text-xs text-muted-foreground">Temps de réponse moyen</div>
        </CardContent></Card>
        <Card><CardContent className="p-4">
          <div className={`text-2xl font-bold ${errorCount > 0 ? "text-destructive" : "text-foreground"}`}>{errorCount}</div>
          <div className="text-xs text-muted-foreground">Erreurs (24h)</div>
        </CardContent></Card>
        <Card><CardContent className="p-4">
          <div className="text-2xl font-bold text-foreground">{activeKeys}/{totalKeys}</div>
          <div className="text-xs text-muted-foreground">Clés actives</div>
        </CardContent></Card>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm flex items-center gap-2">
            <Activity className="w-4 h-4" />
            Journal d'accès récent
            <Badge variant="secondary" className="ml-auto">{logs.length} entrées</Badge>
          </CardTitle>
        </CardHeader>
        <CardContent>
          {logs.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground">
              <Activity className="w-8 h-8 mx-auto mb-2 opacity-50" />
              <p>Aucun accès API enregistré</p>
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Partenaire</TableHead>
                  <TableHead>Endpoint</TableHead>
                  <TableHead>Statut</TableHead>
                  <TableHead>Temps</TableHead>
                  <TableHead>Records</TableHead>
                  <TableHead>IP</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {logs.slice(0, 50).map(log => (
                  <TableRow key={log.id}>
                    <TableCell className="text-xs">{format(new Date(log.created_at), "dd/MM HH:mm:ss")}</TableCell>
                    <TableCell className="text-xs">{log.partner_id ? partnerMap[log.partner_id] || "—" : "—"}</TableCell>
                    <TableCell className="font-mono text-xs">{log.endpoint}</TableCell>
                    <TableCell>
                      <Badge className={log.status_code < 400 ? "bg-green-500/20 text-green-400 border-green-500/30" : "bg-destructive/20 text-destructive border-destructive/30"}>
                        {log.status_code}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-xs">{log.response_time_ms || 0}ms</TableCell>
                    <TableCell className="text-xs">{log.records_returned || 0}</TableCell>
                    <TableCell className="text-xs font-mono">{log.ip_address?.substring(0, 15) || "—"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
