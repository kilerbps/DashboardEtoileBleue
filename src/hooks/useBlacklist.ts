/**
 * useBlacklist — Gestion de la liste noire des utilisateurs bloqués
 *
 * Fournit les hooks pour lister, bloquer et débloquer des citoyens.
 * Les blocages sont temporaires (durée en heures) avec expiration automatique.
 */
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export interface BlockedUser {
  id: string;
  citizen_id: string;
  blocked_by: string;
  reason: string;
  duration_hours: number;
  blocked_at: string;
  expires_at: string;
  is_active: boolean;
  call_id: string | null;
  incident_id: string | null;
  notes: string | null;
  created_at: string;
}

export function useBlockedUsers() {
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: ["blocked-users"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("blocked_users" as any)
        .select("*")
        .eq("is_active", true)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data || []) as unknown as BlockedUser[];
    },
  });

  return query;
}

export function useBlockCitizen() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (params: {
      citizenId: string;
      blockedBy: string;
      reason: string;
      durationHours: number;
      callId?: string;
      incidentId?: string;
      notes?: string;
    }) => {
      const expiresAt = new Date(Date.now() + params.durationHours * 3600 * 1000).toISOString();
      const { data, error } = await supabase
        .from("blocked_users" as any)
        .insert({
          citizen_id: params.citizenId,
          blocked_by: params.blockedBy,
          reason: params.reason,
          duration_hours: params.durationHours,
          expires_at: expiresAt,
          call_id: params.callId || null,
          incident_id: params.incidentId || null,
          notes: params.notes || null,
        })
        .select()
        .single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["blocked-users"] });
    },
  });
}

export function useUnblockCitizen() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (blockId: string) => {
      const { error } = await supabase
        .from("blocked_users" as any)
        .update({ is_active: false })
        .eq("id", blockId);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["blocked-users"] });
    },
  });
}
