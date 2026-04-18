import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    // 1. Verify JWT
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return new Response(JSON.stringify({ error: "Missing authorization" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;

    // Client with user JWT to get user identity
    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });

    const {
      data: { user },
      error: authError,
    } = await userClient.auth.getUser();

    if (authError || !user) {
      return new Response(JSON.stringify({ error: "Invalid token" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // 2. Parse & validate body
    const body = await req.json();
    const newPhone = body?.phone?.trim();

    if (!newPhone || !/^\+\d{7,15}$/.test(newPhone)) {
      return new Response(
        JSON.stringify({ error: "Invalid phone format. Use +XXXXXXXXXXX" }),
        {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        }
      );
    }

    // 3. Admin client to update auth.users
    const adminClient = createClient(supabaseUrl, serviceRoleKey);

    const { error: updateAuthError } =
      await adminClient.auth.admin.updateUserById(user.id, { phone: newPhone });

    if (updateAuthError) {
      return new Response(
        JSON.stringify({ error: updateAuthError.message }),
        {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        }
      );
    }

    // 4. Update users_directory
    const { error: updateDirError } = await adminClient
      .from("users_directory")
      .update({ phone: newPhone })
      .eq("auth_user_id", user.id);

    if (updateDirError) {
      console.error("users_directory update failed:", updateDirError);
    }

    // 5. Insert confirmation notification
    await adminClient.from("notifications").insert({
      user_id: user.id,
      title: "Numéro mis à jour",
      message: `Votre numéro a été changé en ${newPhone}`,
      type: "info",
    });

    return new Response(
      JSON.stringify({ success: true, phone: newPhone }),
      {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err.message || "Internal error" }),
      {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      }
    );
  }
});
