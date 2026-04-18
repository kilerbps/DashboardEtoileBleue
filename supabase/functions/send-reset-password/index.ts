import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

function resetEmailHtml(resetUrl: string): string {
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
    <h1 style="margin:0 0 8px;font-size:18px;font-weight:600;color:#161616;">Réinitialisation du mot de passe</h1>
    <p style="margin:0 0 24px;font-size:13px;color:#525252;line-height:1.6;">
      Vous avez demandé la réinitialisation de votre mot de passe. Cliquez sur le bouton ci-dessous pour créer un nouveau mot de passe.
    </p>
    <table cellpadding="0" cellspacing="0" style="margin-bottom:24px;"><tr><td style="background:#4589FF;border-radius:4px;">
      <a href="${resetUrl}" style="display:inline-block;padding:12px 28px;color:#ffffff;font-size:12px;font-weight:600;text-decoration:none;letter-spacing:1px;text-transform:uppercase;">Réinitialiser mon mot de passe</a>
    </td></tr></table>
    <p style="margin:0 0 8px;font-size:11px;color:#a8a8a8;line-height:1.5;">
      Si vous n'avez pas demandé cette réinitialisation, ignorez ce message.
    </p>
    <p style="margin:0;font-size:10px;color:#c6c6c6;word-break:break-all;">${resetUrl}</p>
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
    const { email } = await req.json();
    if (!email) {
      return new Response(
        JSON.stringify({ error: "Email requis" }),
        {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        }
      );
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const resendApiKey = Deno.env.get("RESEND_API_KEY")!;

    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const origin = req.headers.get("origin") || "https://blue-star-command.lovable.app";

    const { data: linkData, error: linkError } =
      await adminClient.auth.admin.generateLink({
        type: "recovery",
        email,
        options: { redirectTo: `${origin}/reset-password` },
      });

    if (linkError) {
      // Don't reveal if user exists or not
      return new Response(
        JSON.stringify({ success: true }),
        {
          status: 200,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        }
      );
    }

    // Build reset URL with token
    const actionLink = linkData?.properties?.action_link;
    if (!actionLink) {
      return new Response(
        JSON.stringify({ success: true }),
        {
          status: 200,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        }
      );
    }

    const emailHtml = resetEmailHtml(actionLink);

    console.log(`[send-reset-password] Sending reset email to: ${email}`);

    const resendRes = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${resendApiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: "PABX Étoile Bleue <onboarding@resend.dev>",
        to: [email],
        subject: "Réinitialisation de votre mot de passe",
        html: emailHtml,
      }),
    });

    const resendBody = await resendRes.text();
    console.log(`[send-reset-password] Resend status: ${resendRes.status}, body: ${resendBody}`);

    if (!resendRes.ok) {
      console.error(`[send-reset-password] Resend error: ${resendBody}`);
    }

    return new Response(
      JSON.stringify({ success: true }),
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
