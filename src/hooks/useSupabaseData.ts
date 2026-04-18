/**
 * Hooks centralisés pour récupérer les données depuis Supabase
 * Remplace les imports mockData dans tous les modules
 */

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useEffect, useRef } from "react";

let _channelCounter = 0;
const uniqueChannel = (base: string) => `${base}-${++_channelCounter}-${Date.now()}`;

// ─── Types adaptés au frontend ─────────────────────────────────────────────

export type UserRole = 'citoyen' | 'secouriste' | 'call_center' | 'hopital' | 'volontaire' | 'superviseur' | 'admin';

export interface DBUserDirectory {
  id: string;
  auth_user_id: string | null;
  role: UserRole;
  first_name: string;
  last_name: string;
  email: string | null;
  phone: string | null;
  grade: string | null;
  matricule: string | null;
  type: string | null;
  specialization: string | null;
  assigned_unit_id: string | null;
  available: boolean | null;
  pin_code: string | null;
  agent_login_id: string | null;
  credentials_sent: boolean | null;
  date_of_birth: string | null;
  address: string | null;
  id_number: string | null;
  call_count: number | null;
  last_call_at: string | null;
  notes: string | null;
  photo_url: string | null;
  status: string | null;
  created_at: string;
  updated_at: string;
}


export interface DBUnit {
  id: string;
  callsign: string;
  type: string;
  status: string;
  location_lat: number | null;
  location_lng: number | null;
  heading: number | null;
  agent_name: string | null;
  battery: number | null;
  network: string | null;
  app_version: string | null;
  tablet_id: string | null;
  vehicle_type: string | null;
  vehicle_plate: string | null;
  personnel: string[] | null;
  last_location_update: string | null;
  created_at: string;
  updated_at: string;
}

// Legacy types kept for backward compatibility — mapped from users_directory
export interface DBAgent {
  id: string;
  first_name: string;
  last_name: string;
  grade: string;
  type: string;
  phone: string;
  matricule: string;
  specialization: string | null;
  available: boolean | null;
  assigned_unit_id: string | null;
  photo_url: string | null;
  date_joined: string | null;
  pin_code: string | null;
  agent_login_id: string | null;
  credentials_sent: boolean | null;
  created_at: string;
  updated_at: string;
}

export interface DBCitizen {
  id: string;
  full_name: string;
  phone: string | null;
  date_of_birth: string | null;
  address: string | null;
  email: string | null;
  call_count: number | null;
  last_call_at: string | null;
  notes: string | null;
  id_number: string | null;
  location_lat: number | null;
  location_lng: number | null;
  auth_user_id: string | null;
  blood_type: string | null;
  allergies: string[] | null;
  medical_history: string[] | null;
  medications: string[] | null;
  emergency_contact_name: string | null;
  emergency_contact_phone: string | null;
  status: string | null;
  language: string | null;
  created_at: string;
  updated_at: string;
}

export interface DBStructure {
  id: string;
  name: string;
  short_name: string | null;
  official_name: string | null;
  type: string;
  lat: number | null;
  lng: number | null;
  address: string;
  phone: string;
  capacity: number | null;
  available_beds: number | null;
  operating_hours: string | null;
  specialties: string[] | null;
  equipment: string[] | null;
  is_open: boolean | null;
  contact_person: string | null;
  rating: number | null;
  linked_user_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface DBIncident {
  id: string;
  reference: string;
  title: string;
  type: string;
  description: string | null;
  priority: string;
  status: string;
  caller_name: string | null;
  caller_phone: string | null;
  location_lat: number | null;
  location_lng: number | null;
  location_address: string | null;
  assigned_operator_id: string | null;
  notes: string | null;
  media_urls: string[] | null;
  resolved_at: string | null;
  archived_at: string | null;
  commune: string | null;
  ville: string | null;
  province: string | null;
  caller_realtime_lat: number | null;
  caller_realtime_lng: number | null;
  caller_realtime_updated_at: string | null;
  citizen_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface DBSignalement {
  id: string;
  reference: string;
  category: string;
  title: string;
  description: string | null;
  citizen_name: string | null;
  citizen_phone: string | null;
  is_anonymous: boolean | null;
  province: string;
  ville: string;
  commune: string | null;
  lat: number | null;
  lng: number | null;
  structure_name: string | null;
  structure_id: string | null;
  priority: string;
  status: string;
  assigned_to: string | null;
  created_at: string;
  updated_at: string;
}

export interface DBSignalementNote {
  id: string;
  signalement_id: string;
  author: string;
  text: string;
  created_at: string;
}

export interface DBDispatch {
  id: string;
  incident_id: string;
  unit_id: string;
  dispatched_by: string | null;
  dispatched_at: string;
  arrived_at: string | null;
  completed_at: string | null;
  status: string;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

// ─── Hooks ──────────────────────────────────────────────────────────────────

export function useUnits() {
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: ["units"],
    queryFn: async () => {
      const { data, error } = await supabase.from("units").select("*").order("callsign");
      if (error) throw error;
      return data as DBUnit[];
    },
  });

  // Realtime subscription
  useEffect(() => {
    const channel = supabase
      .channel(uniqueChannel("units-realtime"))
      .on("postgres_changes", { event: "*", schema: "public", table: "units" }, () => {
        queryClient.invalidateQueries({ queryKey: ["units"] });
      })
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [queryClient]);

  return query;
}

/** @deprecated Use useUsersDirectory(['secouriste']) instead — reads from users_directory */
export function useAgents() {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ["agents-from-directory"],
    queryFn: async () => {
      const { data, error } = await supabase.from("users_directory").select("*").in("role", ["secouriste"]).order("last_name");
      if (error) throw error;
      return (data || []).map((d: any) => ({
        id: d.id, first_name: d.first_name, last_name: d.last_name,
        grade: d.grade || "Agent", type: d.type || "police", phone: d.phone || "",
        matricule: d.matricule || "", specialization: d.specialization,
        available: d.available, assigned_unit_id: d.assigned_unit_id,
        photo_url: d.photo_url, date_joined: d.created_at,
        pin_code: d.pin_code, agent_login_id: d.agent_login_id,
        credentials_sent: d.credentials_sent, created_at: d.created_at, updated_at: d.updated_at,
      })) as DBAgent[];
    },
  });
  useEffect(() => {
    const channel = supabase.channel(uniqueChannel("agents-realtime-dir"))
      .on("postgres_changes", { event: "*", schema: "public", table: "users_directory" }, () => {
        queryClient.invalidateQueries({ queryKey: ["agents-from-directory"] });
      }).subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [queryClient]);
  return query;
}

export function useStructures() {
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: ["health_structures"],
    queryFn: async () => {
      // Paginate to fetch ALL structures (Supabase default limit is 1000)
      const allData: DBStructure[] = [];
      const pageSize = 1000;
      let from = 0;
      let hasMore = true;
      while (hasMore) {
        const { data, error } = await supabase
          .from("health_structures")
          .select("*")
          .order("name")
          .range(from, from + pageSize - 1);
        if (error) throw error;
        if (data && data.length > 0) {
          allData.push(...(data as DBStructure[]));
          from += pageSize;
          hasMore = data.length === pageSize;
        } else {
          hasMore = false;
        }
      }
      return allData;
    },
  });

  useEffect(() => {
    const channel = supabase
      .channel(uniqueChannel("structures-realtime"))
      .on("postgres_changes", { event: "*", schema: "public", table: "health_structures" }, () => {
        queryClient.invalidateQueries({ queryKey: ["health_structures"] });
      })
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [queryClient]);

  return query;
}

/**
 * Annuaire citoyens — PAGINÉ (50 par défaut)
 * Pour les recherches, utiliser useCitizensSearch() avec filtre côté serveur
 */
/** @deprecated Use useUsersDirectory(['citoyen']) — reads from users_directory */
export function useCitizens(limit: number = 50) {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ["citizens-from-directory", limit],
    queryFn: async () => {
      const { data, error } = await supabase.from("users_directory").select("*").eq("role", "citoyen").order("last_name").limit(limit);
      if (error) throw error;
      return (data || []).map((d: any) => ({
        id: d.id, full_name: `${d.first_name} ${d.last_name}`.trim(), phone: d.phone,
        date_of_birth: d.date_of_birth, address: d.address, email: d.email,
        call_count: d.call_count, last_call_at: d.last_call_at, notes: d.notes,
        id_number: d.id_number, location_lat: null, location_lng: null,
        auth_user_id: d.auth_user_id,
        blood_type: d.blood_type, allergies: d.allergies, medical_history: d.medical_history,
        medications: d.medications, emergency_contact_name: d.emergency_contact_name,
        emergency_contact_phone: d.emergency_contact_phone,
        status: d.status, language: d.language,
        created_at: d.created_at, updated_at: d.updated_at,
      })) as DBCitizen[];
    },
    staleTime: 60000,
  });
  useEffect(() => {
    const channel = supabase.channel(uniqueChannel("citizens-realtime-dir"))
      .on("postgres_changes", { event: "*", schema: "public", table: "users_directory" }, () => {
        queryClient.invalidateQueries({ queryKey: ["citizens-from-directory"] });
      }).subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [queryClient]);
  return query;
}

/**
 * Incidents — charge les 200 derniers max pour perf
 * Les incidents actifs sont rarement plus de 100 simultanément
 */
export function useIncidents() {
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: ["incidents"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("incidents")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(200);
      if (error) throw error;
      return data as DBIncident[];
    },
    staleTime: 5000, // Cache 5s — Realtime invalide le cache instantanément
    refetchOnWindowFocus: true,
  });

  useEffect(() => {
    const channel = supabase
      .channel(uniqueChannel("incidents-realtime"))
      .on("postgres_changes", { event: "*", schema: "public", table: "incidents" }, () => {
        queryClient.invalidateQueries({ queryKey: ["incidents"] });
      })
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [queryClient]);

  return query;
}

export function useSignalements() {
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: ["signalements"],
    queryFn: async () => {
      const { data, error } = await supabase.from("signalements").select("*").order("created_at", { ascending: false }).limit(200);
      if (error) throw error;
      return data as DBSignalement[];
    },
  });

  useEffect(() => {
    const channel = supabase
      .channel(uniqueChannel("signalements-realtime"))
      .on("postgres_changes", { event: "*", schema: "public", table: "signalements" }, () => {
        queryClient.invalidateQueries({ queryKey: ["signalements"] });
      })
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [queryClient]);

  return query;
}

export interface DBSignalementMedia {
  id: string;
  signalement_id: string;
  type: string;
  url: string;
  thumbnail: string | null;
  duration: number | null;
  filename: string;
  created_at: string;
}

export function useSignalementNotes(signalementId: string | null) {
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: ["signalement_notes", signalementId],
    queryFn: async () => {
      if (!signalementId) return [];
      const { data, error } = await supabase
        .from("signalement_notes")
        .select("*")
        .eq("signalement_id", signalementId)
        .order("created_at");
      if (error) throw error;
      return data as DBSignalementNote[];
    },
    enabled: !!signalementId,
  });

  // Realtime listener for signalement_notes
  useEffect(() => {
    if (!signalementId) return;
    const channel = supabase
      .channel(uniqueChannel("signalement-notes-rt"))
      .on("postgres_changes", {
        event: "*", schema: "public", table: "signalement_notes",
        filter: `signalement_id=eq.${signalementId}`,
      }, () => {
        queryClient.invalidateQueries({ queryKey: ["signalement_notes", signalementId] });
      })
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [queryClient, signalementId]);

  return query;
}

export function useSignalementMedia(signalementId: string | null) {
  return useQuery({
    queryKey: ["signalement_media", signalementId],
    queryFn: async () => {
      if (!signalementId) return [];
      const { data, error } = await supabase
        .from("signalement_media")
        .select("*")
        .eq("signalement_id", signalementId)
        .order("created_at");
      if (error) throw error;
      const rows = data as DBSignalementMedia[];

      // Generate signed URLs for media stored in private buckets
      const withSignedUrls = await Promise.all(
        rows.map(async (m) => {
          try {
            // Extract bucket and path from the stored URL
            const match = m.url.match(/\/storage\/v1\/object\/(?:public|sign)\/([^/]+)\/(.+)/);
            if (match) {
              const [, bucket, path] = match;
              const { data: signedData, error: signError } = await supabase.storage
                .from(bucket)
                .createSignedUrl(decodeURIComponent(path), 3600); // 1 hour
              if (!signError && signedData?.signedUrl) {
                return { ...m, url: signedData.signedUrl, thumbnail: m.thumbnail ? signedData.signedUrl : m.thumbnail };
              }
            }
          } catch {
            // fallback to original URL
          }
          return m;
        })
      );
      return withSignedUrls;
    },
    enabled: !!signalementId,
  });
}

export function useDispatches() {
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: ["dispatches"],
    queryFn: async () => {
      const { data, error } = await supabase.from("dispatches").select("*").order("dispatched_at", { ascending: false }).limit(200);
      if (error) throw error;
      return data as DBDispatch[];
    },
  });

  useEffect(() => {
    const channel = supabase
      .channel(uniqueChannel("dispatches-realtime"))
      .on("postgres_changes", { event: "*", schema: "public", table: "dispatches" }, () => {
        queryClient.invalidateQueries({ queryKey: ["dispatches"] });
      })
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [queryClient]);

  return query;
}

/**
 * Historique des appels — PAGINÉ pour performance
 * Charge les 50 derniers appels, avec possibilité de charger plus
 */
export function useCallHistory(limit: number = 50) {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ["call_history", limit],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("call_history")
        .select("*")
        .order("started_at", { ascending: false })
        .limit(limit);
      if (error) throw error;
      return data;
    },
    staleTime: 30000, // Cache valide 30s — réduit les requêtes
  });

  useEffect(() => {
    const channel = supabase
      .channel(uniqueChannel("call-history-realtime"))
      .on("postgres_changes", { event: "*", schema: "public", table: "call_history" }, () => {
        queryClient.invalidateQueries({ queryKey: ["call_history"] });
      })
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [queryClient]);

  return query;
}

export interface DBCallRecording {
  id: string;
  call_id: string;
  file_url: string;
  file_type: string;
  duration_seconds: number | null;
  file_size_bytes: number | null;
  agora_resource_id: string | null;
  agora_sid: string | null;
  created_at: string;
}

export function useCallRecordings() {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ["call_recordings"],
    queryFn: async () => {
      const { data, error } = await supabase.from("call_recordings").select("*").order("created_at", { ascending: false }).limit(100);
      if (error) throw error;
      return data as DBCallRecording[];
    },
  });

  useEffect(() => {
    const channel = supabase
      .channel(uniqueChannel("call-recordings-realtime"))
      .on("postgres_changes", { event: "*", schema: "public", table: "call_recordings" }, () => {
        queryClient.invalidateQueries({ queryKey: ["call_recordings"] });
      })
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [queryClient]);

  return query;
}

// ─── KPI computations ───────────────────────────────────────────────────────

export function useKPIs() {
  const { data: incidents } = useIncidents();
  const { data: units } = useUnits();
  const { data: agents } = useAgents();
  const { data: structures } = useStructures();
  const { data: dispatches } = useDispatches();
  const queryClient = useQueryClient();

  const now24h = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

  // Pending calls from call_queue (realtime)
  const { data: queueData } = useQuery({
    queryKey: ["call_queue_kpi"],
    queryFn: async () => {
      const { data, error } = await supabase.from("call_queue").select("id, status").in("status", ["waiting"]);
      if (error) throw error;
      return data;
    },
    staleTime: 3000,
    refetchInterval: 5000,
  });

  // Abandoned + total calls in last 24h from call_queue
  const { data: queueStats24h } = useQuery({
    queryKey: ["call_queue_stats_24h"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("call_queue")
        .select("id, status")
        .gte("created_at", now24h);
      if (error) throw error;
      const total = data?.length ?? 0;
      const abandoned = data?.filter(q => q.status === "abandoned").length ?? 0;
      return { total, abandoned };
    },
    staleTime: 5000,
    refetchInterval: 10000,
  });

  // Realtime for call_queue
  useEffect(() => {
    const channel = supabase
      .channel(uniqueChannel("kpi-queue-rt"))
      .on("postgres_changes", { event: "*", schema: "public", table: "call_queue" }, () => {
        queryClient.invalidateQueries({ queryKey: ["call_queue_kpi"] });
        queryClient.invalidateQueries({ queryKey: ["call_queue_stats_24h"] });
      })
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [queryClient]);

  const activeInterventions = incidents?.filter(i => ["in_progress", "dispatched", "new"].includes(i.status)).length ?? 0;
  const pendingCalls = queueData?.length ?? 0;
  const totalUnits = units?.length ?? 0;
  const availableUnits = units?.filter(u => u.status === "available").length ?? 0;
  const onlineUnits = units?.filter(u => u.status !== "offline").length ?? 0;
  const fleetAvailability = totalUnits > 0 ? Math.round((availableUnits / totalUnits) * 1000) / 10 : 0;

  // Taux de résolution — fenêtre 24h
  const recent = incidents?.filter(i => new Date(i.created_at).getTime() >= Date.now() - 86400000) ?? [];
  const resolvedRecent = recent.filter(i => i.status === "resolved").length;
  const totalRecent = recent.length || 1;
  const resolvedRate = Math.round((resolvedRecent / totalRecent) * 1000) / 10;

  // Taux d'abandon réel — depuis call_queue 24h
  const abandonedRate = (queueStats24h?.total ?? 0) > 0
    ? Math.round((queueStats24h!.abandoned / queueStats24h!.total) * 1000) / 10
    : 0;

  // Temps de réponse moyen — dispatches des dernières 24h uniquement
  const recentDispatches = dispatches?.filter(d =>
    d.arrived_at && d.dispatched_at &&
    new Date(d.dispatched_at).getTime() >= Date.now() - 86400000
  ) ?? [];
  const avgResponseTime = recentDispatches.length > 0
    ? Math.round(
        recentDispatches.reduce((acc, d) => {
          const dispatched = new Date(d.dispatched_at).getTime();
          const arrived = new Date(d.arrived_at!).getTime();
          return acc + (arrived - dispatched) / 60000;
        }, 0) / recentDispatches.length * 10
      ) / 10
    : 0;

  // Structures with active access
  const structuresWithAccess = structures?.filter(s => s.linked_user_id).length ?? 0;
  const structuresOpen = structures?.filter(s => s.is_open).length ?? 0;

  return {
    activeInterventions,
    pendingCalls,
    avgResponseTime,
    fleetAvailability,
    resolvedRate,
    abandonedRate,
    totalUnits,
    onlineUnits,
    totalStructures: structures?.length ?? 0,
    structuresWithAccess,
    structuresOpen,
    totalAgents: agents?.length ?? 0,
  };
}

// ─── Mutations ──────────────────────────────────────────────────────────────

export function useCreateUnit() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (unit: Partial<DBUnit>) => {
      const { data, error } = await supabase.from("units").insert(unit as any).select().single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["units"] }),
  });
}

export function useUpdateUnit() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...updates }: Partial<DBUnit> & { id: string }) => {
      const { data, error } = await supabase.from("units").update(updates as any).eq("id", id).select().single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["units"] }),
  });
}

export function useDeleteUnit() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("units").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["units"] }),
  });
}

export function useCreateAgent() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (agent: Partial<DBAgent>) => {
      const { data, error } = await supabase.from("users_directory").insert({ ...agent, role: "secouriste" } as any).select().single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["agents-from-directory"] }),
  });
}

export function useUpdateAgent() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...updates }: Partial<DBAgent> & { id: string }) => {
      const { data, error } = await supabase.from("users_directory").update(updates as any).eq("id", id).select().single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["agents-from-directory"] }),
  });
}

export function useDeleteAgent() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("users_directory").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["agents-from-directory"] }),
  });
}

export function useCreateStructure() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (structure: Partial<DBStructure>) => {
      const { data, error } = await supabase.from("health_structures").insert(structure as any).select().single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["health_structures"] }),
  });
}

export function useUpdateStructure() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...updates }: Partial<DBStructure> & { id: string }) => {
      const { data, error } = await supabase.from("health_structures").update(updates as any).eq("id", id).select().single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["health_structures"] }),
  });
}

export function useDeleteStructure() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("health_structures").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["health_structures"] }),
  });
}

export function useCreateSignalement() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (sig: Partial<DBSignalement>) => {
      const { data, error } = await supabase.from("signalements").insert(sig as any).select().single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["signalements"] }),
  });
}

export function useUpdateSignalement() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...updates }: Partial<DBSignalement> & { id: string }) => {
      const payload = { ...updates, updated_at: new Date().toISOString() };
      const { data, error } = await supabase.from("signalements").update(payload as any).eq("id", id).select().single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["signalements"] }),
  });
}

export function useCreateSignalementNote() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (note: { signalement_id: string; author: string; text: string }) => {
      const { data, error } = await supabase.from("signalement_notes").insert(note).select().single();
      if (error) throw error;
      return data;
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ["signalement_notes", variables.signalement_id] });
    },
  });
}

export function useCreateIncident() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (incident: Partial<DBIncident>) => {
      const { data, error } = await supabase.from("incidents").insert(incident as any).select().single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["incidents"] }),
  });
}

export function useUpdateIncident() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...updates }: Partial<DBIncident> & { id: string }) => {
      const { data, error } = await supabase.from("incidents").update(updates as any).eq("id", id).select().single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["incidents"] }),
  });
}

export function useCreateDispatch() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (dispatch: Partial<DBDispatch>) => {
      const { data, error } = await supabase.from("dispatches").insert(dispatch as any).select().single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["dispatches"] }),
  });
}

export function useUpdateDispatch() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...updates }: Partial<DBDispatch> & { id: string }) => {
      const { data, error } = await supabase.from("dispatches").update(updates as any).eq("id", id).select().single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["dispatches"] }),
  });
}

export function useUpdateCitizen() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...updates }: Partial<DBCitizen> & { id: string }) => {
      const mapped: any = { ...updates };
      if (updates.full_name) {
        const parts = updates.full_name.split(" ");
        mapped.first_name = parts[0];
        mapped.last_name = parts.slice(1).join(" ");
        delete mapped.full_name;
      }
      delete mapped.location_lat; delete mapped.location_lng;
      const { data, error } = await supabase.from("users_directory").update(mapped).eq("id", id).select().single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["citizens-from-directory"] }),
  });
}

export function useCreateCitizen() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (citizen: Partial<DBCitizen>) => {
      const parts = (citizen.full_name || "").split(" ");
      const mapped: any = {
        first_name: parts[0] || "", last_name: parts.slice(1).join(" ") || "",
        phone: citizen.phone, email: citizen.email, address: citizen.address,
        date_of_birth: citizen.date_of_birth, id_number: citizen.id_number,
        notes: citizen.notes, role: "citoyen",
      };
      const { data, error } = await supabase.from("users_directory").insert(mapped).select().single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["citizens-from-directory"] }),
  });
}

// ─── Citizen Incidents ──────────────────────────────────────────────────────

export function useCitizenIncidents(citizenAuthUserId: string | null) {
  return useQuery({
    queryKey: ["citizen_incidents", citizenAuthUserId],
    queryFn: async () => {
      if (!citizenAuthUserId) return [];
      const { data, error } = await supabase
        .from("incidents")
        .select("*")
        .eq("citizen_id", citizenAuthUserId)
        .order("created_at", { ascending: false })
        .limit(10);
      if (error) throw error;
      return data as DBIncident[];
    },
    enabled: !!citizenAuthUserId,
  });
}

// ─── SOS Questionnaire Responses ────────────────────────────────────────────

export interface DBSOSResponse {
  id: string;
  incident_id: string | null;
  call_id: string | null;
  question_key: string;
  question_text: string;
  answer: string | null;
  answered_at: string | null;
  created_at: string;
  citizen_id: string | null;
  gravity_score: number;
  gravity_level: string;
  answers: Record<string, any>;
}

export function useSOSResponses(incidentId: string | null) {
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: ["sos_responses", incidentId],
    queryFn: async () => {
      if (!incidentId) return [];
      const { data, error } = await supabase
        .from("sos_responses")
        .select("*")
        .eq("incident_id", incidentId)
        .order("created_at");
      if (error) throw error;
      return data as DBSOSResponse[];
    },
    enabled: !!incidentId,
  });

  // Realtime pour mises à jour instantanées des réponses SOS
  useEffect(() => {
    if (!incidentId) return;
    const channel = supabase
      .channel(uniqueChannel("sos-responses-realtime"))
      .on("postgres_changes", {
        event: "*",
        schema: "public",
        table: "sos_responses",
        filter: `incident_id=eq.${incidentId}`,
      }, () => {
        queryClient.invalidateQueries({ queryKey: ["sos_responses", incidentId] });
      })
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [queryClient, incidentId]);

  return query;
}

// ─── Operator Profiles (with presence) ──────────────────────────────────────

export interface DBProfile {
  id: string;
  user_id: string;
  full_name: string;
  role: string;
  status: string;
  avatar_url: string | null;
  phone: string | null;
  badge_number: string | null;
  is_on_call: boolean;
  active_call_id: string | null;
  last_seen_at: string | null;
  created_at: string;
  updated_at: string;
}

/** @deprecated Use useUsersDirectory instead — reads from users_directory */
export function useProfiles() {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ["profiles-from-directory"],
    queryFn: async () => {
      const { data, error } = await supabase.from("users_directory").select("*").in("role", ["call_center", "superviseur", "admin"]).order("last_name");
      if (error) throw error;
      return (data || []).map((d: any) => ({
        id: d.id, user_id: d.auth_user_id || d.id, full_name: `${d.first_name} ${d.last_name}`.trim(),
        role: d.role, status: d.status || "offline", avatar_url: d.photo_url,
        phone: d.phone, badge_number: d.matricule, is_on_call: d.is_on_call || false,
        active_call_id: d.active_call_id, last_seen_at: d.last_seen_at,
        created_at: d.created_at, updated_at: d.updated_at,
      })) as DBProfile[];
    },
  });
  useEffect(() => {
    const channel = supabase.channel(uniqueChannel("profiles-realtime-dir"))
      .on("postgres_changes", { event: "*", schema: "public", table: "users_directory" }, () => {
        queryClient.invalidateQueries({ queryKey: ["profiles-from-directory"] });
      }).subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [queryClient]);
  return query;
}

export function useUpdateProfile() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...updates }: { id: string; [key: string]: any }) => {
      const { data, error } = await supabase.from("users_directory").update(updates).eq("id", id).select().single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["profiles-from-directory"] }),
  });
}

// ─── Call history with geographic filtering ─────────────────────────────────

export function useCallHistoryFiltered(filters?: { commune?: string; ville?: string; province?: string }) {
  return useQuery({
    queryKey: ["call_history_filtered", filters],
    queryFn: async () => {
      let query = supabase.from("call_history").select("*").order("started_at", { ascending: false });
      if (filters?.commune) query = query.eq("commune", filters.commune);
      if (filters?.ville) query = query.eq("ville", filters.ville);
      if (filters?.province) query = query.eq("province", filters.province);
      const { data, error } = await query;
      if (error) throw error;
      return data;
    },
  });
}

// ─── Operator call statistics ───────────────────────────────────────────────

export function useOperatorCallStats(operatorId: string | null) {
  return useQuery({
    queryKey: ["operator_call_stats", operatorId],
    queryFn: async () => {
      if (!operatorId) return null;
      const { data, error } = await supabase
        .from("call_history")
        .select("*")
        .eq("operator_id", operatorId)
        .order("started_at", { ascending: false });
      if (error) throw error;
      const total = data.length;
      const completed = data.filter(c => c.status === "completed").length;
      const missed = data.filter(c => c.status === "missed").length;
      const totalDuration = data.reduce((acc, c) => acc + (c.duration_seconds || 0), 0);
      return { total, completed, missed, totalDuration, calls: data };
    },
    enabled: !!operatorId,
  });
}

export function useCreateCallHistory() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (call: any) => {
      const { data, error } = await supabase.from("call_history").insert(call).select().single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["call_history"] }),
  });
}

export function useUpdateCallHistory() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...updates }: { id: string; [key: string]: any }) => {
      const { data, error } = await supabase.from("call_history").update(updates).eq("id", id).select().single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["call_history"] }),
  });
}

// ─── Users Directory (Unified) ──────────────────────────────────────────────

export function useUsersDirectory(roleFilter?: UserRole | UserRole[]) {
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: ["users_directory", roleFilter],
    queryFn: async () => {
      let q = supabase.from("users_directory").select("*").order("last_name");
      if (roleFilter) {
        if (Array.isArray(roleFilter)) {
          q = q.in("role", roleFilter);
        } else {
          q = q.eq("role", roleFilter);
        }
      }
      const { data, error } = await q;
      if (error) throw error;
      return data as DBUserDirectory[];
    },
  });

  useEffect(() => {
    const channel = supabase
      .channel(uniqueChannel("users-directory-realtime"))
      .on("postgres_changes", { event: "*", schema: "public", table: "users_directory" }, () => {
        queryClient.invalidateQueries({ queryKey: ["users_directory"] });
      })
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [queryClient]);

  return query;
}

export function useCreateUserDirectory() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (user: Partial<DBUserDirectory>) => {
      const { data, error } = await supabase.from("users_directory").insert(user as any).select().single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["users_directory"] }),
  });
}

export function useUpdateUserDirectory() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...updates }: Partial<DBUserDirectory> & { id: string }) => {
      const { data, error } = await supabase.from("users_directory").update(updates as any).eq("id", id).select().single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["users_directory"] }),
  });
}

export function useDeleteUserDirectory() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("users_directory").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["users_directory"] }),
  });
}

// ─── Field Reports (signalements terrain urgentistes) ──────────────────────

export interface DBFieldReport {
  id: string;
  user_id: string;
  unit_id: string | null;
  category: string;
  severity: string;
  description: string;
  location_lat: number | null;
  location_lng: number | null;
  status: string | null;
  created_at: string | null;
  updated_at: string | null;
  dispatch_id: string | null;
  incident_id: string | null;
  media_urls: string[] | null;
}

export function useFieldReports() {
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: ["field_reports"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("field_reports")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(200);
      if (error) throw error;
      return data as DBFieldReport[];
    },
  });

  useEffect(() => {
    const channel = supabase
      .channel(uniqueChannel("field-reports-realtime"))
      .on("postgres_changes", { event: "*", schema: "public", table: "field_reports" }, () => {
        queryClient.invalidateQueries({ queryKey: ["field_reports"] });
      })
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [queryClient]);

  return query;
}

export function useUpdateFieldReport() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...updates }: { id: string; status?: string }) => {
      const { error } = await supabase.from("field_reports").update(updates).eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["field_reports"] }),
  });
}
