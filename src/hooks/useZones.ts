/**
 * useZones — Hooks pour la gestion des zones opérationnelles + zones de santé
 * React Query + Supabase Realtime
 */

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useMemo, useCallback } from "react";
import { findHealthZone, type HealthZoneInfo } from "@/lib/geo";
import healthZonesGeoJSON from "@/data/kinshasa-health-zones.json";
import { supabase } from "@/integrations/supabase/client";
import { useEffect } from "react";

export interface OperationalZone {
  id: string;
  name: string;
  description: string | null;
  color: string;
  communes: string[];
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface ZoneUnit {
  id: string;
  zone_id: string;
  unit_id: string;
  assigned_at: string;
}

export interface CommuneHealthData {
  id: string;
  commune_name: string;
  zone_sante_name: string;
  nb_aires_sante: number;
  nb_villages_avenues: number;
  population: number;
  nb_ess: number;
}

// ── Fetch zones ──
export function useZones() {
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: ["operational_zones"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("operational_zones")
        .select("*")
        .order("created_at", { ascending: true });
      if (error) throw error;
      return data as OperationalZone[];
    },
  });

  useEffect(() => {
    const channel = supabase
      .channel("zones-realtime")
      .on("postgres_changes", { event: "*", schema: "public", table: "operational_zones" }, () => {
        queryClient.invalidateQueries({ queryKey: ["operational_zones"] });
      })
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [queryClient]);

  return query;
}

// ── Fetch zone_units ──
export function useZoneUnits() {
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: ["zone_units"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("zone_units")
        .select("*")
        .order("assigned_at", { ascending: true });
      if (error) throw error;
      return data as ZoneUnit[];
    },
  });

  useEffect(() => {
    const channel = supabase
      .channel("zone-units-realtime")
      .on("postgres_changes", { event: "*", schema: "public", table: "zone_units" }, () => {
        queryClient.invalidateQueries({ queryKey: ["zone_units"] });
      })
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [queryClient]);

  return query;
}

// ── Fetch commune health data ──
export function useHealthData() {
  return useQuery({
    queryKey: ["commune_health_data"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("commune_health_data")
        .select("*")
        .order("commune_name");
      if (error) throw error;
      return data as CommuneHealthData[];
    },
    staleTime: 5 * 60 * 1000, // 5 min cache
  });
}

// ── Mutations ──
export function useCreateZone() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (zone: { name: string; description?: string; color?: string; communes?: string[] }) => {
      const { data, error } = await supabase
        .from("operational_zones")
        .insert({
          name: zone.name,
          description: zone.description || null,
          color: zone.color || "#3B82F6",
          communes: zone.communes || [],
        })
        .select()
        .single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["operational_zones"] }),
  });
}

export function useUpdateZone() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...updates }: Partial<OperationalZone> & { id: string }) => {
      const { data, error } = await supabase
        .from("operational_zones")
        .update({ ...updates, updated_at: new Date().toISOString() })
        .eq("id", id)
        .select()
        .single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["operational_zones"] }),
  });
}

export function useDeleteZone() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("operational_zones").delete().eq("id", id);
      if (error) throw error;
    },
    onMutate: async (id: string) => {
      await queryClient.cancelQueries({ queryKey: ["operational_zones"] });
      const previous = queryClient.getQueryData<OperationalZone[]>(["operational_zones"]);
      queryClient.setQueryData<OperationalZone[]>(["operational_zones"], old => (old || []).filter(z => z.id !== id));
      return { previous };
    },
    onError: (_err, _id, context) => {
      if (context?.previous) queryClient.setQueryData(["operational_zones"], context.previous);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["operational_zones"] }),
  });
}

export function useAssignUnit() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ zone_id, unit_id }: { zone_id: string; unit_id: string }) => {
      const { data, error } = await supabase
        .from("zone_units")
        .insert({ zone_id, unit_id })
        .select()
        .single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["zone_units"] });
      queryClient.invalidateQueries({ queryKey: ["units"] });
    },
  });
}

export function useUnassignUnit() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ zone_id, unit_id }: { zone_id: string; unit_id: string }) => {
      const { error } = await supabase
        .from("zone_units")
        .delete()
        .eq("zone_id", zone_id)
        .eq("unit_id", unit_id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["zone_units"] });
      queryClient.invalidateQueries({ queryKey: ["units"] });
    },
  });
}

// ── Health zone lookup (point-in-polygon) ──
export function useHealthZoneLookup() {
  const geoJSON = useMemo(() => healthZonesGeoJSON, []);

  const getHealthZone = useCallback((lat: number, lng: number): HealthZoneInfo | null => {
    return findHealthZone(lat, lng, geoJSON);
  }, [geoJSON]);

  return { getHealthZone, healthZonesGeoJSON: geoJSON };
}
