/**
 * useActiveRescuers — Suivi GPS temps réel des secouristes via Supabase Realtime
 * Enrichi avec les vrais noms depuis users_directory
 */

import { useState, useEffect, useCallback } from "react";
import { supabase } from "@/integrations/supabase/client";

export interface ActiveRescuer {
  id: string;
  user_id: string;
  lat: number;
  lng: number;
  accuracy: number | null;
  heading: number | null;
  speed: number | null;
  battery: number | null;
  status: string | null;
  updated_at: string;
  display_name: string | null;
  role: string | null;
}

async function fetchNames(userIds: string[]): Promise<Record<string, { name: string; role: string | null }>> {
  if (!userIds.length) return {};
  const { data } = await supabase
    .from("users_directory")
    .select("auth_user_id, first_name, last_name, role")
    .in("auth_user_id", userIds);

  const map: Record<string, { name: string; role: string | null }> = {};
  if (data) {
    for (const d of data) {
      const name = [d.first_name, d.last_name].filter(Boolean).join(" ").trim();
      map[d.auth_user_id] = { name: name || null as any, role: d.role };
    }
  }
  return map;
}

function enrichRescuers(rescuers: ActiveRescuer[], nameMap: Record<string, { name: string; role: string | null }>): ActiveRescuer[] {
  return rescuers.map(r => ({
    ...r,
    display_name: nameMap[r.user_id]?.name || r.display_name || null,
    role: nameMap[r.user_id]?.role || r.role || null,
  }));
}

export function useActiveRescuers() {
  const [rescuers, setRescuers] = useState<ActiveRescuer[]>([]);

  const enrichWithNames = useCallback(async (list: ActiveRescuer[]): Promise<ActiveRescuer[]> => {
    const ids = list.map(r => r.user_id);
    const nameMap = await fetchNames(ids);
    return enrichRescuers(list, nameMap);
  }, []);

  useEffect(() => {
    const load = async () => {
      const { data } = await supabase
        .from("active_rescuers")
        .select("*")
        .gte("updated_at", new Date(Date.now() - 5 * 60 * 1000).toISOString());

      if (data) {
        const base = (data as any[]).map(d => ({ ...d, display_name: null, role: null })) as ActiveRescuer[];
        const enriched = await enrichWithNames(base);
        setRescuers(enriched);
      }
    };

    load();

    const channel = supabase
      .channel(`active-rescuers-realtime-${Date.now()}-${Math.random().toString(36).slice(2,7)}`)
      .on("postgres_changes", {
        event: "*",
        schema: "public",
        table: "active_rescuers",
      }, async (payload) => {
        if (payload.eventType === "DELETE") {
          setRescuers(prev => prev.filter(r => r.id !== (payload.old as any).id));
        } else {
          const updated = { ...(payload.new as any), display_name: null, role: null } as ActiveRescuer;
          // Fetch name for this user
          const nameMap = await fetchNames([updated.user_id]);
          updated.display_name = nameMap[updated.user_id]?.name || null;
          updated.role = nameMap[updated.user_id]?.role || null;

          setRescuers(prev => {
            const idx = prev.findIndex(r => r.user_id === updated.user_id);
            if (idx >= 0) {
              const next = [...prev];
              next[idx] = updated;
              return next;
            }
            return [...prev, updated];
          });
        }
      })
      .subscribe();

    return () => { supabase.removeChannel(channel); };
  }, [enrichWithNames]);

  return rescuers;
}
