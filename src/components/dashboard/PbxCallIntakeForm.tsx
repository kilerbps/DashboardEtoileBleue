/**
 * PbxCallIntakeForm — Formulaire de prise d'appel PBX (numéro inconnu)
 * 
 * Fonctionnalités :
 * - Saisie manuelle : nom, numéro de rappel, qualité, adresse, commune
 * - Lookup Cell ID → cell_towers_cache pour localisation approximative
 * - Historique d'appels par numéro de téléphone
 * - Enregistrement rapide du contact dans users_directory
 */

import { useState, useEffect, useCallback } from "react";
import {
  User, Phone, MapPin, Radio, Search, Save, History,
  ChevronDown, AlertTriangle, CheckCircle2, Loader2,
  Signal, Antenna, UserPlus, X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

// ── Types ──────────────────────────────────────────────────────────────────

interface CellLookupResult {
  lat: number;
  lng: number;
  radio: string;
  range: number;
  operator: string;
  operatorColor: string;
}

interface CallHistoryEntry {
  id: string;
  created_at: string;
  caller_name: string | null;
  status: string;
  call_type: string;
  duration_seconds: number | null;
}

interface PbxCallIntakeFormProps {
  callerNumber: string;
  callerDisplay: string;
  incidentId?: string;
  callHistoryId?: string;
  onLocationFound?: (lat: number, lng: number, label: string) => void;
  onClose?: () => void;
}

// ── Operator lookup (MNC → name/color) ─────────────────────────────────────

const MNC_OPERATORS: Record<string, { name: string; color: string }> = {
  "01": { name: "Vodacom", color: "#E60000" },
  "05": { name: "Airtel", color: "#FF6B00" },
  "86": { name: "Orange", color: "#FF8C00" },
  "02": { name: "Tigo", color: "#00A0D2" },
  "04": { name: "Africell", color: "#4CAF50" },
};

function getOperatorInfo(mnc: number) {
  const key = String(mnc).padStart(2, "0");
  return MNC_OPERATORS[key] || { name: `MNC ${mnc}`, color: "#6B7280" };
}

// ── Communes list ──────────────────────────────────────────────────────────

const COMMUNES_KINSHASA = [
  "Bandalungwa", "Barumbu", "Bumbu", "Gombe", "Kalamu",
  "Kasa-Vubu", "Kimbanseke", "Kinshasa", "Kintambo", "Kisenso",
  "Lemba", "Limete", "Lingwala", "Makala", "Maluku",
  "Masina", "Matete", "Mont-Ngafula", "N'djili", "N'sele",
  "Ngaba", "Ngaliema", "Ngiri-Ngiri", "Selembao",
];

// ── Main Component ─────────────────────────────────────────────────────────

export function PbxCallIntakeForm({
  callerNumber,
  callerDisplay,
  incidentId,
  callHistoryId,
  onLocationFound,
  onClose,
}: PbxCallIntakeFormProps) {
  // Form state
  const [callerName, setCallerName] = useState(callerDisplay || "");
  const [callbackNumber, setCallbackNumber] = useState(callerNumber || "");
  const [callerQuality, setCallerQuality] = useState<string>("victime");
  const [address, setAddress] = useState("");
  const [commune, setCommune] = useState("");
  const [quartier, setQuartier] = useState("");
  const [reperes, setReperes] = useState("");
  const [nbVictimes, setNbVictimes] = useState("");

  // Cell ID state
  const [cellMcc, setCellMcc] = useState("630"); // RDC
  const [cellMnc, setCellMnc] = useState("");
  const [cellLac, setCellLac] = useState("");
  const [cellId, setCellId] = useState("");
  const [cellLookupResult, setCellLookupResult] = useState<CellLookupResult | null>(null);
  const [cellLookupLoading, setCellLookupLoading] = useState(false);
  const [cellLookupError, setCellLookupError] = useState<string | null>(null);

  // History state
  const [callHistory, setCallHistory] = useState<CallHistoryEntry[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  // Save state
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [registeringContact, setRegisteringContact] = useState(false);

  // Tab
  const [activeTab, setActiveTab] = useState<"form" | "cellid" | "history">("form");

  // ── Auto-lookup phone history on mount ────────────────────────────────
  useEffect(() => {
    if (callerNumber && callerNumber !== "Inconnu") {
      lookupHistory(callerNumber);
    }
  }, [callerNumber]);

  // ── Cell ID Lookup ────────────────────────────────────────────────────
  const lookupCellId = useCallback(async () => {
    if (!cellMnc || !cellLac || !cellId) {
      setCellLookupError("Remplissez MNC, LAC et Cell ID");
      return;
    }
    setCellLookupLoading(true);
    setCellLookupError(null);
    setCellLookupResult(null);

    try {
      // Query cell_towers_cache directly
      const { data, error } = await supabase
        .from("cell_towers_cache")
        .select("lat, lng, radio, range, mnc")
        .eq("mcc", parseInt(cellMcc))
        .eq("mnc", parseInt(cellMnc))
        .eq("lac", parseInt(cellLac))
        .eq("cellid", parseInt(cellId))
        .limit(1)
        .maybeSingle();

      if (error) throw new Error(error.message);

      if (data) {
        const op = getOperatorInfo(data.mnc);
        const result: CellLookupResult = {
          lat: data.lat,
          lng: data.lng,
          radio: data.radio,
          range: data.range || 1000,
          operator: op.name,
          operatorColor: op.color,
        };
        setCellLookupResult(result);
        onLocationFound?.(result.lat, result.lng, `Antenne ${op.name} ${data.radio} (±${result.range}m)`);
        toast.success(`Antenne trouvée : ${op.name} ${data.radio}`, {
          description: `Position approximative : ${data.lat.toFixed(5)}, ${data.lng.toFixed(5)} (±${result.range}m)`,
        });
      } else {
        // Try OpenCellID proxy as fallback
        const projectId = import.meta.env.VITE_SUPABASE_PROJECT_ID;
        const anonKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
        const fnUrl = `https://${projectId}.supabase.co/functions/v1/opencellid-proxy?latmin=-5&latmax=-3&lonmin=14&lonmax=17&mcc=${cellMcc}&limit=5000`;
        
        const res = await fetch(fnUrl, {
          headers: {
            "Authorization": `Bearer ${anonKey}`,
            "apikey": anonKey!,
          },
        });
        
        if (res.ok) {
          const apiData = await res.json();
          const match = (apiData.cells || []).find(
            (c: any) => c.mnc === parseInt(cellMnc) && c.lac === parseInt(cellLac) && c.cellid === parseInt(cellId)
          );
          
          if (match) {
            const op = getOperatorInfo(match.mnc);
            const result: CellLookupResult = {
              lat: match.lat,
              lng: match.lon,
              radio: match.radio || "GSM",
              range: match.range || 1000,
              operator: op.name,
              operatorColor: op.color,
            };
            setCellLookupResult(result);
            onLocationFound?.(result.lat, result.lng, `Antenne ${op.name} ${result.radio} (±${result.range}m)`);
            toast.success(`Antenne trouvée via API : ${op.name}`);
          } else {
            setCellLookupError("Antenne non trouvée dans la base. Vérifiez les valeurs MCC/MNC/LAC/CellID.");
          }
        } else {
          setCellLookupError("Antenne non trouvée dans le cache local.");
        }
      }
    } catch (err: any) {
      setCellLookupError(err.message || "Erreur de recherche");
    } finally {
      setCellLookupLoading(false);
    }
  }, [cellMcc, cellMnc, cellLac, cellId, onLocationFound]);

  // ── History lookup ────────────────────────────────────────────────────
  const lookupHistory = async (phone: string) => {
    if (!phone) return;
    setHistoryLoading(true);
    try {
      const digits = phone.replace(/\D/g, "");
      const suffix = digits.length >= 9 ? digits.slice(-9) : digits;

      const { data } = await supabase
        .from("call_history")
        .select("id, created_at, caller_name, status, call_type, duration_seconds")
        .or(`caller_phone.ilike.%${suffix}`)
        .order("created_at", { ascending: false })
        .limit(20);

      setCallHistory(data || []);
    } catch {
      // ignore
    } finally {
      setHistoryLoading(false);
    }
  };

  // ── Save form data to incident ────────────────────────────────────────
  const handleSave = async () => {
    if (!incidentId) {
      toast.error("Aucun incident associé à cet appel.");
      return;
    }
    setSaving(true);
    try {
      const locationAddress = [address, quartier, commune ? `Commune de ${commune}` : ""]
        .filter(Boolean).join(", ");

      const updates: Record<string, any> = {
        caller_name: callerName || null,
        caller_phone: callbackNumber || null,
        location_address: locationAddress || null,
        commune: commune || null,
        description: [
          callerQuality !== "victime" ? `Qualité: ${callerQuality}` : "",
          reperes ? `Repères: ${reperes}` : "",
          nbVictimes ? `Victimes: ${nbVictimes}` : "",
        ].filter(Boolean).join(" | ") || null,
        updated_at: new Date().toISOString(),
      };

      // If Cell ID found location, update GPS
      if (cellLookupResult) {
        updates.location_lat = cellLookupResult.lat;
        updates.location_lng = cellLookupResult.lng;
        updates.network_state = `${cellLookupResult.operator} ${cellLookupResult.radio}`;
      }

      const { error } = await supabase
        .from("incidents")
        .update(updates)
        .eq("id", incidentId);

      if (error) throw new Error(error.message);

      // Also update call_history
      if (callHistoryId) {
        await supabase
          .from("call_history")
          .update({
            caller_name: callerName || null,
            caller_phone: callbackNumber || null,
            caller_lat: cellLookupResult?.lat || null,
            caller_lng: cellLookupResult?.lng || null,
          })
          .eq("id", callHistoryId);
      }

      setSaved(true);
      toast.success("Informations enregistrées sur l'incident");
    } catch (err: any) {
      toast.error(`Erreur : ${err.message}`);
    } finally {
      setSaving(false);
    }
  };

  // ── Quick-register contact ────────────────────────────────────────────
  const handleRegisterContact = async () => {
    if (!callerName || !callbackNumber) {
      toast.error("Nom et numéro requis pour enregistrer le contact.");
      return;
    }
    setRegisteringContact(true);
    try {
      // Check if already exists
      const digits = callbackNumber.replace(/\D/g, "");
      const suffix = digits.length >= 9 ? digits.slice(-9) : digits;
      const { data: existing } = await supabase
        .from("users_directory")
        .select("id")
        .or(`phone.ilike.%${suffix}`)
        .limit(1)
        .maybeSingle();

      if (existing) {
        toast.info("Ce numéro est déjà enregistré dans le répertoire.");
        return;
      }

      const nameParts = callerName.trim().split(/\s+/);
      const firstName = nameParts[0] || callerName;
      const lastName = nameParts.slice(1).join(" ") || "";

      const { error } = await supabase
        .from("users_directory")
        .insert({
          first_name: firstName,
          last_name: lastName,
          phone: callbackNumber,
          role: "citizen" as any,
          status: "offline",
          address: [address, quartier, commune].filter(Boolean).join(", ") || null,
        });

      if (error) throw new Error(error.message);
      toast.success(`Contact "${callerName}" enregistré dans le répertoire`);
    } catch (err: any) {
      toast.error(`Erreur : ${err.message}`);
    } finally {
      setRegisteringContact(false);
    }
  };

  // ── Render ────────────────────────────────────────────────────────────

  return (
    <div className="bg-card border border-border rounded-lg shadow-lg overflow-hidden max-h-[85vh] flex flex-col">
      {/* Header */}
      <div className="flex items-center justify-between px-3 py-2 bg-warning/10 border-b border-warning/30">
        <div className="flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-warning" />
          <span className="text-xs font-bold text-warning uppercase tracking-wider">
            Prise d'appel PBX — Numéro inconnu
          </span>
        </div>
        {onClose && (
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground">
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Tabs */}
      <div className="flex border-b border-border">
        {([
          { key: "form", icon: User, label: "Formulaire" },
          { key: "cellid", icon: Antenna, label: "Cell ID / Localisation" },
          { key: "history", icon: History, label: `Historique${callHistory.length ? ` (${callHistory.length})` : ""}` },
        ] as const).map(tab => (
          <button
            key={tab.key}
            onClick={() => setActiveTab(tab.key)}
            className={cn(
              "flex-1 flex items-center justify-center gap-1.5 px-2 py-2 text-[10px] font-semibold transition-colors border-b-2",
              activeTab === tab.key
                ? "border-primary text-primary bg-primary/5"
                : "border-transparent text-muted-foreground hover:text-foreground"
            )}
          >
            <tab.icon className="w-3 h-3" />
            {tab.label}
          </button>
        ))}
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        {/* ─── TAB: Formulaire ──────────────────────────────────────── */}
        {activeTab === "form" && (
          <div className="space-y-3">
            {/* Nom */}
            <div>
              <label className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider mb-1 block">
                Nom de l'appelant *
              </label>
              <div className="relative">
                <User className="absolute left-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
                <input
                  type="text"
                  value={callerName}
                  onChange={e => setCallerName(e.target.value)}
                  placeholder="Nom complet de l'appelant"
                  className="w-full pl-8 pr-3 py-2 text-xs bg-background border border-border rounded-md focus:ring-1 focus:ring-primary"
                />
              </div>
            </div>

            {/* Numéro de rappel */}
            <div>
              <label className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider mb-1 block">
                Numéro de rappel *
              </label>
              <div className="relative">
                <Phone className="absolute left-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
                <input
                  type="tel"
                  value={callbackNumber}
                  onChange={e => setCallbackNumber(e.target.value)}
                  placeholder="+243..."
                  className="w-full pl-8 pr-3 py-2 text-xs bg-background border border-border rounded-md focus:ring-1 focus:ring-primary"
                />
              </div>
            </div>

            {/* Qualité de l'appelant */}
            <div>
              <label className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider mb-1 block">
                Qualité de l'appelant *
              </label>
              <div className="grid grid-cols-4 gap-1">
                {["victime", "temoin", "proche", "autorite"].map(q => (
                  <button
                    key={q}
                    onClick={() => setCallerQuality(q)}
                    className={cn(
                      "px-2 py-1.5 text-[10px] font-medium rounded-md border transition-colors",
                      callerQuality === q
                        ? "bg-primary text-primary-foreground border-primary"
                        : "bg-background text-muted-foreground border-border hover:bg-accent"
                    )}
                  >
                    {q === "victime" ? "Victime" : q === "temoin" ? "Témoin" : q === "proche" ? "Proche" : "Autorité"}
                  </button>
                ))}
              </div>
            </div>

            {/* Adresse / Avenue */}
            <div>
              <label className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider mb-1 block">
                Adresse / Avenue *
              </label>
              <div className="relative">
                <MapPin className="absolute left-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
                <input
                  type="text"
                  value={address}
                  onChange={e => setAddress(e.target.value)}
                  placeholder="Avenue, numéro..."
                  className="w-full pl-8 pr-3 py-2 text-xs bg-background border border-border rounded-md focus:ring-1 focus:ring-primary"
                />
              </div>
            </div>

            {/* Commune */}
            <div>
              <label className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider mb-1 block">
                Commune *
              </label>
              <select
                value={commune}
                onChange={e => setCommune(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-background border border-border rounded-md focus:ring-1 focus:ring-primary"
              >
                <option value="">— Sélectionnez —</option>
                {COMMUNES_KINSHASA.map(c => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>

            {/* Quartier + Repères */}
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider mb-1 block">
                  Quartier
                </label>
                <input
                  type="text"
                  value={quartier}
                  onChange={e => setQuartier(e.target.value)}
                  placeholder="Quartier"
                  className="w-full px-3 py-2 text-xs bg-background border border-border rounded-md focus:ring-1 focus:ring-primary"
                />
              </div>
              <div>
                <label className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider mb-1 block">
                  Nb. victimes
                </label>
                <input
                  type="number"
                  min="0"
                  value={nbVictimes}
                  onChange={e => setNbVictimes(e.target.value)}
                  placeholder="0"
                  className="w-full px-3 py-2 text-xs bg-background border border-border rounded-md focus:ring-1 focus:ring-primary"
                />
              </div>
            </div>

            {/* Points de repère */}
            <div>
              <label className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider mb-1 block">
                Points de repère
              </label>
              <textarea
                value={reperes}
                onChange={e => setReperes(e.target.value)}
                placeholder="Église, marché, école, bâtiment connu à proximité..."
                rows={2}
                className="w-full px-3 py-2 text-xs bg-background border border-border rounded-md focus:ring-1 focus:ring-primary resize-none"
              />
            </div>

            {/* Actions */}
            <div className="flex gap-2 pt-1">
              <button
                onClick={handleSave}
                disabled={saving || !callerName}
                className={cn(
                  "flex-1 flex items-center justify-center gap-1.5 px-3 py-2 text-[10px] font-semibold rounded-md transition-colors",
                  saved
                    ? "bg-success/10 text-success border border-success/30"
                    : "bg-primary text-primary-foreground hover:bg-primary/90"
                )}
              >
                {saving ? <Loader2 className="w-3 h-3 animate-spin" /> : saved ? <CheckCircle2 className="w-3 h-3" /> : <Save className="w-3 h-3" />}
                {saved ? "Enregistré" : "Enregistrer sur l'incident"}
              </button>
              <button
                onClick={handleRegisterContact}
                disabled={registeringContact || !callerName || !callbackNumber}
                className="flex items-center gap-1.5 px-3 py-2 text-[10px] font-semibold rounded-md bg-accent text-accent-foreground hover:bg-accent/80 transition-colors"
              >
                {registeringContact ? <Loader2 className="w-3 h-3 animate-spin" /> : <UserPlus className="w-3 h-3" />}
                Enregistrer contact
              </button>
            </div>
          </div>
        )}

        {/* ─── TAB: Cell ID / Localisation ─────────────────────────── */}
        {activeTab === "cellid" && (
          <div className="space-y-3">
            <div className="bg-accent/30 rounded-md p-2.5">
              <p className="text-[10px] text-muted-foreground leading-relaxed">
                <strong className="text-foreground">Localisation par Cell ID</strong> — Entrez les identifiants de l'antenne relais
                (disponibles via le panneau GoIP ou les headers SIP) pour retrouver la position approximative de l'appelant.
              </p>
            </div>

            {/* MCC (pre-filled for RDC) */}
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider mb-1 block">
                  MCC (pays)
                </label>
                <input
                  type="text"
                  value={cellMcc}
                  onChange={e => setCellMcc(e.target.value)}
                  placeholder="630"
                  className="w-full px-3 py-2 text-xs bg-background border border-border rounded-md focus:ring-1 focus:ring-primary font-mono"
                />
              </div>
              <div>
                <label className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider mb-1 block">
                  MNC (opérateur) *
                </label>
                <select
                  value={cellMnc}
                  onChange={e => setCellMnc(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-background border border-border rounded-md focus:ring-1 focus:ring-primary"
                >
                  <option value="">— Sélectionnez —</option>
                  <option value="1">01 — Vodacom</option>
                  <option value="5">05 — Airtel</option>
                  <option value="86">86 — Orange</option>
                  <option value="2">02 — Tigo</option>
                  <option value="4">04 — Africell</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider mb-1 block">
                  LAC (zone) *
                </label>
                <input
                  type="text"
                  value={cellLac}
                  onChange={e => setCellLac(e.target.value)}
                  placeholder="Ex: 12345"
                  className="w-full px-3 py-2 text-xs bg-background border border-border rounded-md focus:ring-1 focus:ring-primary font-mono"
                />
              </div>
              <div>
                <label className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider mb-1 block">
                  Cell ID *
                </label>
                <input
                  type="text"
                  value={cellId}
                  onChange={e => setCellId(e.target.value)}
                  placeholder="Ex: 67890"
                  className="w-full px-3 py-2 text-xs bg-background border border-border rounded-md focus:ring-1 focus:ring-primary font-mono"
                />
              </div>
            </div>

            {/* Search button */}
            <button
              onClick={lookupCellId}
              disabled={cellLookupLoading || !cellMnc || !cellLac || !cellId}
              className="w-full flex items-center justify-center gap-2 px-3 py-2.5 text-xs font-semibold bg-primary text-primary-foreground rounded-md hover:bg-primary/90 transition-colors disabled:opacity-50"
            >
              {cellLookupLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
              Rechercher l'antenne
            </button>

            {/* Result */}
            {cellLookupError && (
              <div className="flex items-start gap-2 bg-destructive/10 border border-destructive/30 rounded-md p-2.5">
                <AlertTriangle className="w-3.5 h-3.5 text-destructive mt-0.5 flex-shrink-0" />
                <p className="text-[10px] text-destructive">{cellLookupError}</p>
              </div>
            )}

            {cellLookupResult && (
              <div className="bg-success/10 border border-success/30 rounded-md p-3 space-y-2">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-success" />
                  <span className="text-xs font-bold text-success">Antenne trouvée</span>
                </div>

                <div className="grid grid-cols-2 gap-2 text-[10px]">
                  <div>
                    <span className="text-muted-foreground">Opérateur</span>
                    <div className="flex items-center gap-1 mt-0.5">
                      <span className="w-2 h-2 rounded-full" style={{ backgroundColor: cellLookupResult.operatorColor }} />
                      <span className="font-semibold text-foreground">{cellLookupResult.operator}</span>
                    </div>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Type réseau</span>
                    <p className="font-semibold text-foreground mt-0.5">{cellLookupResult.radio}</p>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Position</span>
                    <p className="font-mono font-semibold text-foreground mt-0.5">
                      {cellLookupResult.lat.toFixed(5)}, {cellLookupResult.lng.toFixed(5)}
                    </p>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Précision</span>
                    <p className="font-semibold text-foreground mt-0.5">±{cellLookupResult.range}m</p>
                  </div>
                </div>

                <p className="text-[9px] text-muted-foreground italic">
                  📍 La position correspond à l'antenne relais, pas à la position exacte de l'appelant.
                  L'appelant se trouve dans un rayon de ~{cellLookupResult.range}m autour de ce point.
                </p>
              </div>
            )}

            {/* GoIP instructions */}
            <div className="bg-muted/50 rounded-md p-2.5 space-y-1">
              <p className="text-[10px] font-semibold text-foreground">💡 Où trouver le Cell ID ?</p>
              <ul className="text-[9px] text-muted-foreground space-y-0.5 list-disc list-inside">
                <li><strong>GoIP Web Panel</strong> → Status → GSM Module → Cell ID, LAC</li>
                <li><strong>Headers SIP</strong> → X-CellID / X-LAC (si configuré)</li>
                <li><strong>AT Commands</strong> → AT+CREG? ou AT+CENG?</li>
                <li><strong>GoIP API</strong> → /goip/status → cell_id, lac, mnc</li>
              </ul>
            </div>
          </div>
        )}

        {/* ─── TAB: Historique ─────────────────────────────────────── */}
        {activeTab === "history" && (
          <div className="space-y-2">
            {historyLoading ? (
              <div className="flex items-center justify-center py-6">
                <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />
              </div>
            ) : callHistory.length === 0 ? (
              <div className="text-center py-6">
                <History className="w-6 h-6 text-muted-foreground mx-auto mb-2 opacity-50" />
                <p className="text-xs text-muted-foreground">Aucun appel précédent trouvé pour ce numéro.</p>
                <p className="text-[9px] text-muted-foreground mt-1">Premier contact avec la centrale.</p>
              </div>
            ) : (
              <>
                <div className="flex items-center gap-2 mb-2">
                  <History className="w-3.5 h-3.5 text-warning" />
                  <span className="text-xs font-bold text-warning">
                    Appelant récurrent ({callHistory.length} appel{callHistory.length > 1 ? "s" : ""})
                  </span>
                </div>
                {callHistory.map(h => (
                  <div key={h.id} className="flex items-center gap-2 px-2 py-1.5 bg-muted/30 rounded-md">
                    <div className={cn(
                      "w-1.5 h-1.5 rounded-full flex-shrink-0",
                      h.status === "completed" ? "bg-success" : h.status === "missed" ? "bg-destructive" : "bg-warning"
                    )} />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] font-medium text-foreground truncate">
                          {h.caller_name || "Inconnu"}
                        </span>
                        <span className="text-[9px] px-1.5 py-0.5 rounded bg-accent text-accent-foreground font-mono">
                          {h.call_type}
                        </span>
                      </div>
                      <p className="text-[9px] text-muted-foreground">
                        {new Date(h.created_at).toLocaleDateString("fr-FR")} à {new Date(h.created_at).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}
                        {h.duration_seconds ? ` — ${Math.floor(h.duration_seconds / 60)}min${h.duration_seconds % 60}s` : ""}
                      </p>
                    </div>
                  </div>
                ))}
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
