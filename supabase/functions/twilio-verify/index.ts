/**
 * Edge Function: twilio-verify
 * Authentification mobile par SMS OTP via Twilio Verify + Supabase
 *
 * Actions:
 *   send   → Envoie un OTP au numéro de téléphone
 *   verify → Vérifie le code OTP, crée/retrouve l'utilisateur, retourne session Supabase
 */

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

// ─── Helpers ──────────────────────────────────────────────

function normalizePhone(phone: string): string {
  let n = phone.trim().replace(/\s+/g, "");
  if (!n.startsWith("+")) {
    if (n.startsWith("0")) {
      n = "+243" + n.slice(1);
    } else if (n.startsWith("243")) {
      n = "+" + n;
    } else {
      n = "+" + n;
    }
  }
  return n;
}

function twilioAuth(): string {
  const sid = Deno.env.get("TWILIO_ACCOUNT_SID");
  const token = Deno.env.get("TWILIO_AUTH_TOKEN");
  if (!sid || !token) throw new Error("Twilio credentials not configured");
  return btoa(`${sid}:${token}`);
}

function getVerifyServiceSid(): string {
  const sid = Deno.env.get("TWILIO_VERIFY_SERVICE_SID");
  if (!sid) throw new Error("TWILIO_VERIFY_SERVICE_SID not configured");
  return sid;
}

// ─── Twilio Verify API ───────────────────────────────────

async function sendOtp(phone: string): Promise<{ success: boolean; status: string }> {
  const serviceSid = getVerifyServiceSid();
  const res = await fetch(
    `https://verify.twilio.com/v2/Services/${serviceSid}/Verifications`,
    {
      method: "POST",
      headers: {
        Authorization: `Basic ${twilioAuth()}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({ To: phone, Channel: "sms" }),
    }
  );
  const data = await res.json();
  if (!res.ok) {
    throw new Error(`Twilio send error [${res.status}]: ${data.message || JSON.stringify(data)}`);
  }
  return { success: true, status: data.status };
}

async function checkOtp(phone: string, code: string): Promise<boolean> {
  const serviceSid = getVerifyServiceSid();
  const res = await fetch(
    `https://verify.twilio.com/v2/Services/${serviceSid}/VerificationCheck`,
    {
      method: "POST",
      headers: {
        Authorization: `Basic ${twilioAuth()}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({ To: phone, Code: code }),
    }
  );
  const data = await res.json();
  if (!res.ok) {
    throw new Error(`Twilio verify error [${res.status}]: ${data.message || JSON.stringify(data)}`);
  }
  return data.status === "approved";
}

// ─── Main handler ────────────────────────────────────────

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      status: 405,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  try {
    const body = await req.json();
    const { action, phone, code, fullName } = body;

    if (!phone || typeof phone !== "string") {
      return new Response(
        JSON.stringify({ error: "phone is required" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const normalizedPhone = normalizePhone(phone);

    // ── ACTION: SEND ──
    if (action === "send") {
      const result = await sendOtp(normalizedPhone);
      return new Response(JSON.stringify(result), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ── ACTION: VERIFY ──
    if (action === "verify") {
      if (!code || typeof code !== "string") {
        return new Response(
          JSON.stringify({ error: "code is required for verify action" }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const approved = await checkOtp(normalizedPhone, code);
      if (!approved) {
        return new Response(
          JSON.stringify({ error: "Invalid or expired code", code: "INVALID_CODE" }),
          { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      // ── OTP verified — find or create user ──
      const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
      const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
      const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;

      const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
        auth: { autoRefreshToken: false, persistSession: false },
      });

      // Search by phone variants
      const phoneVariants = [normalizedPhone];
      if (normalizedPhone.startsWith("+")) {
        phoneVariants.push(normalizedPhone.slice(1));
      }

      const { data: existingUser } = await supabaseAdmin
        .from("users_directory")
        .select("id, auth_user_id, first_name, last_name, role, phone, date_of_birth")
        .in("phone", phoneVariants)
        .eq("role", "citoyen")
        .maybeSingle();

      let authUserId: string;
      let directoryId: string;
      let isNewUser = false;

      if (existingUser?.auth_user_id) {
        // ── Existing citizen ──
        authUserId = existingUser.auth_user_id;
        directoryId = existingUser.id;

        await supabaseAdmin
          .from("users_directory")
          .update({
            status: "online",
            last_seen_at: new Date().toISOString(),
            phone: normalizedPhone,
          })
          .eq("id", directoryId);
      } else {
        // ── New citizen ──
        isNewUser = true;
        const displayName = fullName || "Citoyen";
        const nameParts = displayName.trim().split(/\s+/);
        const firstName = nameParts[0] || "Citoyen";
        const lastName = nameParts.slice(1).join(" ") || "";

        // Create Supabase Auth user
        const tempPassword = crypto.randomUUID() + "Aa1!";
        const { data: authData, error: authError } =
          await supabaseAdmin.auth.admin.createUser({
            phone: normalizedPhone,
            password: tempPassword,
            phone_confirm: true,
            user_metadata: {
              full_name: displayName,
              role: "citoyen",
            },
          });

        if (authError) {
          if (authError.message?.includes("already")) {
            // Auth user exists — find in directory
            const { data: foundByPhone } = await supabaseAdmin
              .from("users_directory")
              .select("id, auth_user_id")
              .in("phone", phoneVariants)
              .maybeSingle();

            if (foundByPhone?.auth_user_id) {
              authUserId = foundByPhone.auth_user_id;
              directoryId = foundByPhone.id;
            } else {
              throw new Error(`Auth user exists but not found in directory: ${authError.message}`);
            }
          } else {
            throw authError;
          }
        } else {
          authUserId = authData.user.id;

          // Check if trigger auto-created directory entry
          const { data: autoCreated } = await supabaseAdmin
            .from("users_directory")
            .select("id")
            .eq("auth_user_id", authUserId)
            .maybeSingle();

          if (autoCreated) {
            directoryId = autoCreated.id;
            await supabaseAdmin
              .from("users_directory")
              .update({
                phone: normalizedPhone,
                first_name: firstName,
                last_name: lastName,
                role: "citoyen",
                status: "online",
                must_change_password: false,
              })
              .eq("id", directoryId);
          } else {
            const { data: newDir, error: dirError } = await supabaseAdmin
              .from("users_directory")
              .insert({
                auth_user_id: authUserId,
                first_name: firstName,
                last_name: lastName,
                phone: normalizedPhone,
                role: "citoyen",
                status: "online",
                must_change_password: false,
              })
              .select("id")
              .single();

            if (dirError) throw dirError;
            directoryId = newDir.id;
          }
        }
      }

      // ── Generate Supabase session ──
      const sessionPassword = `otp_${crypto.randomUUID()}`;
      const { error: updatePwdError } = await supabaseAdmin.auth.admin.updateUserById(
        authUserId!,
        { password: sessionPassword }
      );
      if (updatePwdError) {
        throw new Error(`Failed to prepare session: ${updatePwdError.message}`);
      }

      const supabaseClient = createClient(supabaseUrl, anonKey, {
        auth: { autoRefreshToken: false, persistSession: false },
      });

      const { data: signInData, error: signInError } =
        await supabaseClient.auth.signInWithPassword({
          phone: normalizedPhone,
          password: sessionPassword,
        });

      if (signInError) {
        throw new Error(`Session creation failed: ${signInError.message}`);
      }

      return new Response(
        JSON.stringify({
          success: true,
          is_new_user: isNewUser,
          session: {
            access_token: signInData.session?.access_token,
            refresh_token: signInData.session?.refresh_token,
            expires_in: signInData.session?.expires_in,
            expires_at: signInData.session?.expires_at,
            token_type: "bearer",
          },
          user: {
            id: directoryId!,
            auth_user_id: authUserId!,
            phone: normalizedPhone,
            role: "citoyen",
            first_name: existingUser?.first_name || fullName || "Citoyen",
            last_name: existingUser?.last_name || "",
            date_of_birth: existingUser?.date_of_birth || null,
          },
        }),
        {
          status: 200,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        }
      );
    }

    return new Response(
      JSON.stringify({ error: "Invalid action. Use 'send' or 'verify'" }),
      { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err: any) {
    console.error("[twilio-verify] Error:", err);
    return new Response(
      JSON.stringify({
        error: err.message || "Internal server error",
        code: err.code || "UNKNOWN",
      }),
      {
        status: err.message?.includes("Invalid") || err.message?.includes("expired") ? 401 : 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      }
    );
  }
});
