/**
 * SipConfigPanel — Panneau de configuration PBX/SIP
 *
 * Phase 3 — Config centralisée :
 * - Admin : peut modifier WSS URL, domaine, enabled (sauvé en DB)
 * - Opérateurs : voient la config serveur en lecture seule, configurent extension+password localement
 * - Validation inline, test de connexion, journal SIP
 */

import { useState, useMemo } from "react";
import { useSip, validateSipConfig, type SipTestResult } from "@/contexts/SipContext";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  Phone, Wifi, WifiOff, Settings, Eye, EyeOff, Save,
  AlertTriangle, RefreshCw, ChevronDown, ScrollText,
  Zap, CheckCircle2, XCircle, Loader2, Lock,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { SipDialpad } from "./SipDialpad";

const STATUS_LABELS: Record<string, { label: string; color: string }> = {
  registered: { label: "Enregistré", color: "bg-success" },
  registering: { label: "Connexion...", color: "bg-warning animate-pulse" },
  reconnecting: { label: "Reconnexion...", color: "bg-warning animate-pulse" },
  unregistered: { label: "Déconnecté", color: "bg-muted-foreground" },
  error: { label: "Erreur", color: "bg-destructive" },
};

export function SipConfigPanel() {
  const {
    config, updateConfig, registrationState, isConfigured,
    activeCall, incomingCall, reconnectAttempt, maxReconnectAttempts,
    lastError, sipLog, testConnection, configLoading,
  } = useSip();
  const { operator } = useAuth();
  const isAdmin = operator?.role === "admin";
  
  const [localConfig, setLocalConfig] = useState(config);
  const [showPassword, setShowPassword] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [logOpen, setLogOpen] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<SipTestResult | null>(null);

  // Sync localConfig when config loads from DB
  const [lastConfigKey, setLastConfigKey] = useState("");
  const configKey = `${config.wssUrl}|${config.sipDomain}|${config.enabled}|${config.extension}`;
  if (configKey !== lastConfigKey && !dirty) {
    setLocalConfig(config);
    setLastConfigKey(configKey);
  }

  const status = STATUS_LABELS[registrationState] || STATUS_LABELS.unregistered;
  const validationErrors = useMemo(() => validateSipConfig(localConfig), [localConfig]);
  const hasErrors = Object.keys(validationErrors).length > 0;

  const handleChange = (field: string, value: string | boolean) => {
    setLocalConfig(prev => ({ ...prev, [field]: value }));
    setDirty(true);
    setTestResult(null);
  };

  const handleSave = () => {
    if (hasErrors) {
      toast.error("Corrigez les erreurs de configuration avant d'enregistrer.");
      return;
    }
    updateConfig(localConfig);
    setDirty(false);
    toast.success("Configuration PBX enregistrée");
  };

  const handleToggleEnabled = (enabled: boolean) => {
    if (!isAdmin) {
      toast.error("Seul l'administrateur peut activer/désactiver le PBX.");
      return;
    }
    if (enabled && hasErrors) {
      toast.error("Corrigez les erreurs de configuration avant d'activer.");
      return;
    }
    const updated = { ...localConfig, enabled };
    setLocalConfig(updated);
    updateConfig(updated);
    setDirty(false);
  };

  const handleTestConnection = async () => {
    if (hasErrors) { toast.error("Corrigez les erreurs avant de tester."); return; }
    setTesting(true);
    setTestResult(null);
    try {
      const result = await testConnection(localConfig);
      setTestResult(result);
      if (result.success) toast.success(result.message);
      else toast.error(result.message);
    } catch {
      setTestResult({ success: false, step: "wss", message: "Erreur inattendue" });
    } finally {
      setTesting(false);
    }
  };

  if (configLoading) {
    return (
      <div className="flex items-center justify-center h-40">
        <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />
        <span className="ml-2 text-xs text-muted-foreground">Chargement de la configuration PBX...</span>
      </div>
    );
  }

  return (
    <div className="space-y-6 p-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-primary/10 flex items-center justify-center">
            <Phone className="w-5 h-5 text-primary" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-foreground">Configuration PBX/SIP</h2>
            <p className="text-xs text-muted-foreground">
              {isAdmin ? "Connexion au PBX via WebRTC" : "Configuration de votre poste SIP"}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span className={cn("w-2.5 h-2.5 rounded-full", status.color)} />
          <Badge variant="outline" className="text-[10px]">{status.label}</Badge>
        </div>
      </div>

      {/* Role info */}
      {!isAdmin && (
        <div className="p-3 rounded-lg border border-border bg-accent/20">
          <div className="flex items-start gap-2">
            <Lock className="w-4 h-4 text-muted-foreground mt-0.5 shrink-0" />
            <div>
              <p className="text-xs font-semibold text-foreground">Configuration serveur gérée par l'admin</p>
              <p className="text-[10px] text-muted-foreground leading-relaxed">
                L'URL du serveur et le domaine SIP sont configurés centralement. Vous pouvez configurer votre extension et mot de passe ci-dessous.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Reconnecting / Error indicators */}
      {registrationState === "reconnecting" && (
        <div className="p-3 rounded-lg border border-warning/30 bg-warning/5">
          <div className="flex items-center gap-2">
            <RefreshCw className="w-4 h-4 text-warning animate-spin" />
            <div>
              <p className="text-xs font-semibold text-foreground">Reconnexion ({reconnectAttempt}/{maxReconnectAttempts})</p>
              <p className="text-[10px] text-muted-foreground">Tentative de rétablissement...</p>
            </div>
          </div>
        </div>
      )}

      {lastError && (
        <div className="p-3 rounded-lg border border-destructive/30 bg-destructive/5">
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-destructive mt-0.5 shrink-0" />
            <div>
              <p className="text-xs font-semibold text-foreground">Erreur de connexion</p>
              <p className="text-[10px] text-muted-foreground leading-relaxed">{lastError}</p>
            </div>
          </div>
        </div>
      )}

      {/* Enable/Disable toggle — admin only */}
      <div className="flex items-center justify-between p-3 rounded-lg border border-border bg-accent/30">
        <div className="flex items-center gap-2">
          {config.enabled ? <Wifi className="w-4 h-4 text-success" /> : <WifiOff className="w-4 h-4 text-muted-foreground" />}
          <div>
            <p className="text-xs font-medium text-foreground">Téléphonie SIP</p>
            <p className="text-[10px] text-muted-foreground">
              {config.enabled ? "Connecté au PBX" : "Désactivé — aucun appel SIP"}
            </p>
          </div>
        </div>
        <Switch
          checked={localConfig.enabled}
          onCheckedChange={handleToggleEnabled}
          disabled={!isAdmin}
        />
      </div>

      {/* Active/incoming call indicators */}
      {activeCall && (
        <div className="p-3 rounded-lg border border-success/30 bg-success/5">
          <div className="flex items-center gap-2">
            <Phone className="w-4 h-4 text-success animate-pulse" />
            <div>
              <p className="text-xs font-semibold text-foreground">Appel en cours</p>
              <p className="text-[10px] text-muted-foreground">{activeCall.callerDisplay} ({activeCall.callerNumber})</p>
            </div>
          </div>
        </div>
      )}
      {incomingCall && (
        <div className="p-3 rounded-lg border border-warning/30 bg-warning/5 animate-pulse">
          <div className="flex items-center gap-2">
            <Phone className="w-4 h-4 text-warning" />
            <div>
              <p className="text-xs font-semibold text-foreground">Appel entrant</p>
              <p className="text-[10px] text-muted-foreground">{incomingCall.callerDisplay} ({incomingCall.callerNumber})</p>
            </div>
          </div>
        </div>
      )}

      {/* Configuration form */}
      <div className="space-y-4">
        <div className="flex items-center gap-2 mb-2">
          <Settings className="w-4 h-4 text-muted-foreground" />
          <span className="text-xs font-semibold text-foreground uppercase tracking-wider">
            {isAdmin ? "Paramètres serveur (partagés)" : "Serveur (lecture seule)"}
          </span>
        </div>

        <div className="space-y-3">
          <div>
            <Label className="text-[11px] text-muted-foreground">URL Serveur WebSocket (WSS)</Label>
            <Input
              value={localConfig.wssUrl}
              onChange={e => handleChange("wssUrl", e.target.value)}
              placeholder="wss://pbx.en-action.com/ws"
              className={cn("h-8 text-xs mt-1", validationErrors.wssUrl && "border-destructive")}
              disabled={!isAdmin}
            />
            {validationErrors.wssUrl && <p className="text-[10px] text-destructive mt-0.5">{validationErrors.wssUrl}</p>}
          </div>

          <div>
            <Label className="text-[11px] text-muted-foreground">Domaine SIP</Label>
            <Input
              value={localConfig.sipDomain}
              onChange={e => handleChange("sipDomain", e.target.value)}
              placeholder="pbx.en-action.com"
              className={cn("h-8 text-xs mt-1", validationErrors.sipDomain && "border-destructive")}
              disabled={!isAdmin}
            />
            {validationErrors.sipDomain && <p className="text-[10px] text-destructive mt-0.5">{validationErrors.sipDomain}</p>}
          </div>

          <div className="flex items-center gap-2 mt-3 mb-1">
            <Settings className="w-4 h-4 text-muted-foreground" />
            <span className="text-xs font-semibold text-foreground uppercase tracking-wider">
              Identifiants de votre poste
            </span>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label className="text-[11px] text-muted-foreground">Extension</Label>
              <Input
                value={localConfig.extension}
                onChange={e => handleChange("extension", e.target.value)}
                placeholder="1001"
                className={cn("h-8 text-xs mt-1", validationErrors.extension && "border-destructive")}
              />
              {validationErrors.extension && <p className="text-[10px] text-destructive mt-0.5">{validationErrors.extension}</p>}
            </div>
            <div>
              <Label className="text-[11px] text-muted-foreground">Mot de passe SIP</Label>
              <div className="relative mt-1">
                <Input
                  type={showPassword ? "text" : "password"}
                  value={localConfig.password}
                  onChange={e => handleChange("password", e.target.value)}
                  placeholder="••••••••"
                  className={cn("h-8 text-xs pr-8", validationErrors.password && "border-destructive")}
                />
                <button type="button" onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground">
                  {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
              {validationErrors.password && <p className="text-[10px] text-destructive mt-0.5">{validationErrors.password}</p>}
            </div>
          </div>
        </div>

        {/* Action buttons */}
        <div className="flex gap-2">
          {dirty && (
            <Button onClick={handleSave} size="sm" className="flex-1 h-8 text-xs gap-1.5" disabled={hasErrors}>
              <Save className="w-3.5 h-3.5" /> Enregistrer
            </Button>
          )}
          <Button onClick={handleTestConnection} size="sm" variant="outline"
            className={cn("h-8 text-xs gap-1.5", !dirty && "flex-1")} disabled={hasErrors || testing}>
            {testing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Zap className="w-3.5 h-3.5" />}
            {testing ? "Test en cours..." : "Tester la connexion"}
          </Button>
        </div>

        {/* Test result */}
        {testResult && (
          <div className={cn("p-3 rounded-lg border",
            testResult.success ? "border-success/30 bg-success/5" : "border-destructive/30 bg-destructive/5")}>
            <div className="flex items-start gap-2">
              {testResult.success
                ? <CheckCircle2 className="w-4 h-4 text-success mt-0.5 shrink-0" />
                : <XCircle className="w-4 h-4 text-destructive mt-0.5 shrink-0" />}
              <div>
                <p className="text-xs font-semibold text-foreground">
                  {testResult.success ? "Connexion réussie" : `Échec (étape : ${testResult.step === "wss" ? "WebSocket" : "Enregistrement SIP"})`}
                </p>
                <p className="text-[10px] text-muted-foreground leading-relaxed">{testResult.message}</p>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* SIP Log */}
      <Collapsible open={logOpen} onOpenChange={setLogOpen}>
        <CollapsibleTrigger className="flex items-center gap-2 w-full p-2 rounded-lg hover:bg-accent/30 transition-colors">
          <ScrollText className="w-4 h-4 text-muted-foreground" />
          <span className="text-xs font-semibold text-foreground uppercase tracking-wider flex-1 text-left">Journal SIP</span>
          <Badge variant="outline" className="text-[9px]">{sipLog.length}</Badge>
          <ChevronDown className={cn("w-3.5 h-3.5 text-muted-foreground transition-transform", logOpen && "rotate-180")} />
        </CollapsibleTrigger>
        <CollapsibleContent>
          <div className="mt-2 max-h-48 overflow-y-auto rounded-lg border border-border bg-background/50 p-2 space-y-0.5">
            {sipLog.length === 0 ? (
              <p className="text-[10px] text-muted-foreground text-center py-4">Aucun événement</p>
            ) : sipLog.map((entry, i) => (
              <div key={i} className="flex items-start gap-1.5 text-[10px] leading-relaxed font-mono">
                <span className="text-muted-foreground shrink-0 w-[52px]">
                  {new Date(entry.timestamp).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
                </span>
                <span className={cn("shrink-0 w-1.5 h-1.5 rounded-full mt-1",
                  entry.level === "error" ? "bg-destructive" : entry.level === "warn" ? "bg-warning" : "bg-success")} />
                <span className={cn("break-all",
                  entry.level === "error" ? "text-destructive" : entry.level === "warn" ? "text-warning" : "text-muted-foreground")}>
                  {entry.message}
                </span>
              </div>
            ))}
          </div>
        </CollapsibleContent>
      </Collapsible>

      {/* Dialpad — outbound calls */}
      {config.enabled && registrationState === "registered" && !activeCall && (
        <div className="p-3 rounded-lg border border-border bg-card/50">
          <SipDialpad />
        </div>
      )}

      {/* Info */}
      <div className="p-3 rounded-lg bg-muted/30 border border-border">
        <p className="text-[10px] text-muted-foreground leading-relaxed">
          <strong>Production :</strong> Le PBX est exposé via un reverse proxy Nginx avec SSL Let's Encrypt sur <code className="text-primary">wss://pbx.en-action.com/ws</code> (port 443). Extension <strong>1001</strong> réservée au dashboard ; l'extension <strong>1002</strong> est exclusivement utilisée par l'application mobile des urgentistes.
        </p>
      </div>
    </div>
  );
}
