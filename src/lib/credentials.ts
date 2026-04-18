/**
 * Shared credential generation utilities for 6-digit ID/Code access system.
 * Used by PersonnelModule and StructuresModule.
 */
import { supabase } from "@/integrations/supabase/client";

/** Generate a random 6-digit string */
export function generatePIN(): string {
  return String(Math.floor(100000 + Math.random() * 900000));
}

/** Generate a unique 6-digit agent_login_id with DB uniqueness check (max 5 attempts) */
export async function generateUniqueAgentId(): Promise<string> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const id = String(Math.floor(100000 + Math.random() * 900000));
    const { data } = await supabase
      .from("users_directory")
      .select("id")
      .eq("agent_login_id", id)
      .maybeSingle();
    if (!data) return id;
  }
  throw new Error("Impossible de générer un ID unique après 5 tentatives");
}
