import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

const ALLOWED_ROLES = [
  "secouriste",
  "hopital",
  "volontaire",
  "call_center",
  "superviseur",
  "admin",
];

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return jsonResponse({ success: false, error: "Method not allowed" }, 405);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  try {
    const body = await req.json();
    const { agent_login_id, pin_code } = body;

    // 1. Validate input format (6 digits)
    if (
      !agent_login_id ||
      !pin_code ||
      !/^\d{6}$/.test(agent_login_id) ||
      !/^\d{6}$/.test(pin_code)
    ) {
      return jsonResponse(
        { success: false, error: "Identifiant ou code PIN invalide" },
        401
      );
    }

    // 2. Rate limiting (max 5 attempts per agent_login_id per minute)
    const rateLimitKey = `agent-login:${agent_login_id}`;
    const now = new Date();
    const oneMinuteAgo = new Date(now.getTime() - 60_000);

    // Clean expired entries and check count
    await adminClient
      .from("rate_limits")
      .delete()
      .lt("expires_at", now.toISOString());

    const { data: rateLimitData } = await adminClient
      .from("rate_limits")
      .select("id, count")
      .eq("key", rateLimitKey)
      .gte("window_start", oneMinuteAgo.toISOString())
      .order("window_start", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (rateLimitData && rateLimitData.count >= 5) {
      return jsonResponse(
        { success: false, error: "Trop de tentatives. Réessayez dans une minute." },
        429
      );
    }

    // Increment or create rate limit entry
    if (rateLimitData) {
      await adminClient
        .from("rate_limits")
        .update({ count: rateLimitData.count + 1 })
        .eq("id", rateLimitData.id);
    } else {
      await adminClient.from("rate_limits").insert({
        key: rateLimitKey,
        count: 1,
        window_start: now.toISOString(),
        expires_at: new Date(now.getTime() + 60_000).toISOString(),
      });
    }

    // 3. Lookup user in users_directory
    const { data: agent, error: lookupError } = await adminClient
      .from("users_directory")
      .select(
        "id, auth_user_id, role, first_name, last_name, pin_code, must_change_password, email"
      )
      .eq("agent_login_id", agent_login_id)
      .in("role", ALLOWED_ROLES)
      .maybeSingle();

    if (lookupError || !agent) {
      return jsonResponse(
        { success: false, error: "Identifiant ou code PIN invalide" },
        401
      );
    }

    if (!agent.auth_user_id) {
      console.warn("agent-login: user found but no auth_user_id for agent_login_id:", agent_login_id, "user_id:", agent.id);
      return jsonResponse(
        { success: false, error: "Compte non activé. Contactez l'administrateur." },
        401
      );
    }

    // 4. Verify pin_code
    if (agent.pin_code !== pin_code) {
      return jsonResponse(
        { success: false, error: "Identifiant ou code PIN invalide" },
        401
      );
    }

    // 5. Get email from auth.users
    let email = agent.email;
    if (!email) {
      const { data: authUser, error: authError } =
        await adminClient.auth.admin.getUserById(agent.auth_user_id);
      if (authError || !authUser?.user?.email) {
        return jsonResponse(
          { success: false, error: "Compte utilisateur introuvable" },
          500
        );
      }
      email = authUser.user.email;
    }

    // 6. Generate magic link and verify OTP to get a session
    const { data: linkData, error: linkError } =
      await adminClient.auth.admin.generateLink({
        type: "magiclink",
        email: email!,
      });

    if (linkError || !linkData?.properties?.hashed_token) {
      console.error("generateLink error:", linkError);
      return jsonResponse(
        { success: false, error: "Erreur de génération de session" },
        500
      );
    }

    // Extract token_hash from the link properties
    const tokenHash = linkData.properties.hashed_token;

    const { data: sessionData, error: verifyError } =
      await adminClient.auth.verifyOtp({
        type: "magiclink",
        token_hash: tokenHash,
      });

    if (verifyError || !sessionData?.session) {
      console.error("verifyOtp error:", verifyError);
      return jsonResponse(
        { success: false, error: "Erreur de génération de session" },
        500
      );
    }

    // 7. Clear rate limit on success
    await adminClient.from("rate_limits").delete().eq("key", rateLimitKey);

    // 8. If hopital role, fetch linked structure
    let structure = null;
    if (agent.role === "hopital") {
      const { data: structData } = await adminClient
        .from("health_structures")
        .select("*")
        .eq("linked_user_id", agent.id)
        .maybeSingle();
      if (structData) {
        structure = structData;
      }
    }

    // 9. Return session + user profile + structure (if hopital)
    return jsonResponse({
      success: true,
      session: {
        access_token: sessionData.session.access_token,
        refresh_token: sessionData.session.refresh_token,
      },
      user: {
        id: agent.id,
        auth_user_id: agent.auth_user_id,
        role: agent.role,
        first_name: agent.first_name,
        last_name: agent.last_name,
        must_change_password: agent.must_change_password ?? true,
      },
      ...(structure ? { structure } : {}),
    });
  } catch (err: any) {
    console.error("agent-login error:", err);
    return jsonResponse({ success: false, error: "Erreur interne" }, 500);
  }
});
