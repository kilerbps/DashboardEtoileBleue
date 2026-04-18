import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

function generatePassword(length = 10): string {
  const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const lower = "abcdefghjkmnpqrstuvwxyz";
  const digits = "23456789";
  const symbols = "!@#$%&*";
  const all = upper + lower + digits + symbols;
  const mandatory = [
    upper[Math.floor(Math.random() * upper.length)],
    lower[Math.floor(Math.random() * lower.length)],
    digits[Math.floor(Math.random() * digits.length)],
    symbols[Math.floor(Math.random() * symbols.length)],
  ];
  for (let i = mandatory.length; i < length; i++) {
    mandatory.push(all[Math.floor(Math.random() * all.length)]);
  }
  for (let i = mandatory.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [mandatory[i], mandatory[j]] = [mandatory[j], mandatory[i]];
  }
  return mandatory.join("");
}

function credentialsEmailHtml(
  fullName: string,
  email: string,
  password: string,
  loginUrl: string
): string {
  return `<!DOCTYPE html>
<html lang="fr">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"></head>
<body style="margin:0;padding:0;background:#f4f4f4;font-family:'IBM Plex Sans',Arial,sans-serif;">
<table width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f4;padding:40px 0;">
<tr><td align="center">
<table width="480" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:4px;overflow:hidden;">
  <tr><td style="background:#0a0a0a;padding:24px 32px;">
    <table width="100%"><tr>
      <td><span style="color:#4589FF;font-size:11px;font-weight:600;letter-spacing:2px;text-transform:uppercase;">PABX Étoile Bleue</span></td>
      <td align="right"><span style="color:#525252;font-size:9px;letter-spacing:1px;">MINISTÈRE DE LA SANTÉ · RDC</span></td>
    </tr></table>
  </td></tr>
  <tr><td style="padding:32px;">
    <h1 style="margin:0 0 8px;font-size:18px;font-weight:600;color:#161616;">Bienvenue, ${fullName}</h1>
    <p style="margin:0 0 24px;font-size:13px;color:#525252;line-height:1.6;">
      Votre compte opérateur a été créé. Voici vos identifiants de connexion :
    </p>
    <table width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f4;border-radius:4px;margin-bottom:24px;">
      <tr><td style="padding:16px 20px;">
        <p style="margin:0 0 12px;font-size:10px;color:#6f6f6f;text-transform:uppercase;letter-spacing:1px;">Identifiant</p>
        <p style="margin:0 0 16px;font-size:14px;color:#161616;font-weight:500;">${email}</p>
        <p style="margin:0 0 12px;font-size:10px;color:#6f6f6f;text-transform:uppercase;letter-spacing:1px;">Mot de passe temporaire</p>
        <p style="margin:0;font-size:14px;color:#161616;font-family:'IBM Plex Mono',monospace;font-weight:600;letter-spacing:1px;">${password}</p>
      </td></tr>
    </table>
    <table width="100%" cellpadding="0" cellspacing="0" style="background:#FFF8E1;border-left:3px solid #F5A623;border-radius:2px;margin-bottom:24px;">
      <tr><td style="padding:12px 16px;">
        <p style="margin:0;font-size:12px;color:#8A6D3B;line-height:1.5;">
          ⚠ Vous devrez changer ce mot de passe lors de votre première connexion.
        </p>
      </td></tr>
    </table>
    <table cellpadding="0" cellspacing="0"><tr><td style="background:#4589FF;border-radius:4px;">
      <a href="${loginUrl}" style="display:inline-block;padding:12px 28px;color:#ffffff;font-size:12px;font-weight:600;text-decoration:none;letter-spacing:1px;text-transform:uppercase;">Se connecter</a>
    </td></tr></table>
  </td></tr>
  <tr><td style="padding:20px 32px;border-top:1px solid #e0e0e0;">
    <p style="margin:0;font-size:10px;color:#a8a8a8;text-align:center;">
      Accès réservé au personnel autorisé · PABX Étoile Bleue
    </p>
  </td></tr>
</table>
</td></tr></table>
</body></html>`;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return new Response(JSON.stringify({ error: "Non autorisé" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const resendApiKey = Deno.env.get("RESEND_API_KEY")!;

    // Create admin client first (needed for role check + user creation)
    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    // Verify caller identity via JWT
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const callerClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const {
      data: { user: callerUser },
    } = await callerClient.auth.getUser();
    if (!callerUser) {
      console.error("create-user: getUser() failed — invalid or expired token");
      return new Response(JSON.stringify({ error: "Non autorisé" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Use adminClient (service role) to check caller role — bypasses RLS
    const { data: callerProfile, error: profileError } = await adminClient
      .from("users_directory")
      .select("role")
      .eq("auth_user_id", callerUser.id)
      .maybeSingle();

    console.log("create-user: caller uid=", callerUser.id, "role=", callerProfile?.role, "profileError=", profileError);

    if (
      !callerProfile ||
      !["admin", "superviseur", "call_center"].includes(callerProfile.role)
    ) {
      return new Response(
        JSON.stringify({ error: "Rôle insuffisant" }),
        {
          status: 403,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        }
      );
    }

    const { email, full_name, role, structure_id } = await req.json();
    if (!email || !full_name) {
      return new Response(
        JSON.stringify({ error: "Email et nom complet requis" }),
        {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        }
      );
    }

    const password = generatePassword(10);

    // Map role to valid DB enum value for the handle_new_user trigger
    const roleMapping: Record<string, string> = {
      operator: "call_center",
      call_center: "call_center",
      supervisor: "superviseur",
      superviseur: "superviseur",
      admin: "admin",
      hopital: "hopital",
      secouriste: "secouriste",
      volontaire: "volontaire",
    };
    const dbRole = roleMapping[role || "operator"] || "call_center";

    // Create user with service role (adminClient already created above)

    const { data: newUser, error: createError } =
      await adminClient.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: { full_name, role: dbRole },
      });

    if (createError) {
      return new Response(JSON.stringify({ error: createError.message }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // The handle_new_user trigger has already inserted into users_directory.
    // Now UPDATE that entry with additional fields (phone, etc.)
    const userId = newUser.user?.id;
    if (userId) {
      // Wait a moment for the trigger to complete
      await new Promise(r => setTimeout(r, 500));

      const nameParts = full_name.split(" ");
      const updatePayload: Record<string, any> = {
        email,
        first_name: nameParts[0] || full_name,
        last_name: nameParts.slice(1).join(" ") || "",
      };

      await adminClient.from("users_directory")
        .update(updatePayload)
        .eq("auth_user_id", userId);

      // If structure_id provided, find the user entry and link it
      if (structure_id) {
        const { data: userEntry } = await adminClient.from("users_directory")
          .select("id")
          .eq("auth_user_id", userId)
          .maybeSingle();

        if (userEntry?.id) {
          await adminClient.from("health_structures")
            .update({ linked_user_id: userEntry.id } as any)
            .eq("id", structure_id);
        }
      }
    }

    const origin = req.headers.get("origin") || "https://blue-star-command.lovable.app";
    const loginUrl = `${origin}/login`;

    const emailHtml = credentialsEmailHtml(full_name, email, password, loginUrl);

    // Skip email for technical/internal addresses (structures use PIN auth + SMS)
    const isInternalEmail = email.endsWith("@etoilebleue.internal");
    let resendData: any = {};
    let resendRes: Response | null = null;

    if (!isInternalEmail) {
      resendRes = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${resendApiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: "PABX Étoile Bleue <onboarding@resend.dev>",
          to: [email],
          subject: "Vos identifiants PABX Étoile Bleue",
          html: emailHtml,
        }),
      });
      resendData = await resendRes.json();
    }

    return new Response(
      JSON.stringify({
        success: true,
        user_id: userId,
        password,
        email_sent: resendRes ? resendRes.ok : false,
        resend_id: resendData?.id || null,
      }),
      {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      }
    );
  } catch (err: any) {
    return new Response(JSON.stringify({ error: err.message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
