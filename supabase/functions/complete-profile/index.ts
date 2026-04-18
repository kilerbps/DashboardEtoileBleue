/**
 * Edge Function: complete-profile
 * Finalise l'inscription d'un citoyen après vérification OTP.
 * Accepte first_name + last_name (ou full_name) et optionnellement
 * date_of_birth, language, emergency_contact_name, emergency_contact_phone.
 * Authentifié via JWT Supabase.
 */

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return jsonResponse({ success: false, error: "Method not allowed" }, 405);
  }

  try {
    // ── 1. Authenticate via JWT ──
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      return jsonResponse({ success: false, error: "Missing or invalid Authorization header" }, 401);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

    // Validate JWT and extract user id
    const supabaseUser = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const { data: userData, error: userError } = await supabaseUser.auth.getUser();
    if (userError || !userData?.user?.id) {
      console.error("[complete-profile] JWT validation failed:", userError);
      return jsonResponse({ success: false, error: "Invalid or expired token" }, 401);
    }

    const userId = userData.user.id;

    // ── 2. Parse & validate body ──
    let body: Record<string, unknown>;
    try {
      body = await req.json();
    } catch {
      return jsonResponse({ success: false, error: "Invalid JSON body" }, 400);
    }

    // Accept either first_name+last_name or full_name
    let firstName = typeof body.first_name === "string" ? body.first_name.trim() : "";
    let lastName = typeof body.last_name === "string" ? body.last_name.trim() : "";

    if (!firstName && !lastName && typeof body.full_name === "string") {
      const parts = body.full_name.trim().split(/\s+/);
      firstName = parts[0] || "";
      lastName = parts.slice(1).join(" ");
    }

    if (!firstName || firstName.length < 1) {
      return jsonResponse({ success: false, error: "first_name is required (min 1 character)" }, 400);
    }
    if (lastName === undefined || lastName === null) {
      lastName = "";
    }

    // ── 3. Build update payload ──
    const updates: Record<string, unknown> = {
      first_name: firstName,
      last_name: lastName,
      updated_at: new Date().toISOString(),
    };

    // date_of_birth (optional, YYYY-MM-DD)
    if (body.date_of_birth && typeof body.date_of_birth === "string") {
      const dob = body.date_of_birth.trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dob)) {
        return jsonResponse({ success: false, error: "date_of_birth must be YYYY-MM-DD format" }, 400);
      }
      updates.date_of_birth = dob;
    }

    // language (optional)
    if (body.language && typeof body.language === "string") {
      const lang = body.language.trim().toLowerCase();
      if (lang.length >= 2 && lang.length <= 10) {
        updates.language = lang;
      }
    }

    // emergency_contact_name (optional)
    if (typeof body.emergency_contact_name === "string") {
      const ecn = body.emergency_contact_name.trim();
      if (ecn.length > 0) {
        updates.emergency_contact_name = ecn;
      }
    }

    // emergency_contact_phone (optional)
    if (typeof body.emergency_contact_phone === "string") {
      const ecp = body.emergency_contact_phone.trim();
      if (ecp.length > 0) {
        updates.emergency_contact_phone = ecp;
      }
    }

    // ── 4. Update users_directory via service role ──
    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const { data: updated, error: updateError } = await supabaseAdmin
      .from("users_directory")
      .update(updates)
      .eq("auth_user_id", userId)
      .select("id, auth_user_id, first_name, last_name, phone, date_of_birth, role, email, status, language, emergency_contact_name, emergency_contact_phone")
      .single();

    if (updateError) {
      console.error("[complete-profile] DB update error:", updateError);
      // Check if row not found
      if (updateError.code === "PGRST116") {
        return jsonResponse({ success: false, error: "No profile found for this user" }, 404);
      }
      return jsonResponse({ success: false, error: "Failed to update profile" }, 500);
    }

    // ── 5. Return success with persisted data ──
    return jsonResponse({ success: true, user: updated }, 200);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Internal server error";
    console.error("[complete-profile] Unhandled error:", err);
    return jsonResponse({ success: false, error: message }, 500);
  }
});
