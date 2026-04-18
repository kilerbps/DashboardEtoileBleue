/**
 * useCallerGeolocation — Suivi GPS en temps réel de l'appelant via Supabase Realtime
 * Écoute les mises à jour de caller_realtime_lat/lng sur la table incidents
 */

import { useState, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";

export interface CallerPosition {
  lat: number;
  lng: number;
  updatedAt: Date;
  accuracy?: number;
}

export function useCallerGeolocation(incidentId: string | null) {
  const [position, setPosition] = useState<CallerPosition | null>(null);
  const [history, setHistory] = useState<CallerPosition[]>([]);

  useEffect(() => {
    if (!incidentId) {
      setPosition(null);
      setHistory([]);
      return;
    }

    // Initial fetch
    supabase
      .from("incidents")
      .select("caller_realtime_lat, caller_realtime_lng, caller_realtime_updated_at, location_lat, location_lng")
      .eq("id", incidentId)
      .single()
      .then(({ data }) => {
        if (data) {
          const lat = data.caller_realtime_lat ?? data.location_lat;
          const lng = data.caller_realtime_lng ?? data.location_lng;
          if (lat && lng) {
            const pos: CallerPosition = {
              lat,
              lng,
              updatedAt: new Date(data.caller_realtime_updated_at || Date.now()),
            };
            setPosition(pos);
            setHistory([pos]);
          }
        }
      });

    // Subscribe to realtime changes
    const channel = supabase
      .channel(`caller-geo-${incidentId}-${Date.now()}-${Math.random().toString(36).slice(2,7)}`)
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "incidents",
          filter: `id=eq.${incidentId}`,
        },
        (payload) => {
          const newData = payload.new as any;
          if (newData.caller_realtime_lat && newData.caller_realtime_lng) {
            const pos: CallerPosition = {
              lat: newData.caller_realtime_lat,
              lng: newData.caller_realtime_lng,
              updatedAt: new Date(newData.caller_realtime_updated_at || Date.now()),
            };
            setPosition(pos);
            setHistory((prev) => [...prev.slice(-50), pos]); // Keep last 50 points
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [incidentId]);

  return { position, history };
}
