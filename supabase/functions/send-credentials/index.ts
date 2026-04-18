/**
 * Edge Function: send-credentials
 * Envoie les accès (ID agent + PIN) par SMS (Twilio) et/ou Email (Resend)
 */

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

function normalizePhone(phone: string): string {
  let n = phone.trim().replace(/\s+/g, "");
  if (!n.startsWith("+")) {
    if (n.startsWith("0")) n = "+243" + n.slice(1);
    else if (n.startsWith("243")) n = "+" + n;
    else n = "+" + n;
  }
  return n;
}

/** Validate that a phone number has a supported prefix */
function isValidPhonePrefix(normalizedPhone: string): boolean {
  // Only allow +243 (DRC) for now
  return normalizedPhone.startsWith("+243");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    // Auth check
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return new Response(JSON.stringify({ error: "Non autorisé" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const supabase = createClient(supabaseUrl, supabaseKey, {
      global: { headers: { Authorization: authHeader } },
    });

    const { data: { user }, error: authErr } = await supabase.auth.getUser();
    if (authErr || !user) {
      return new Response(JSON.stringify({ error: "Non autorisé" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Check caller role
    const serviceClient = createClient(supabaseUrl, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data: callerProfile } = await serviceClient
      .from("users_directory")
      .select("role")
      .eq("auth_user_id", user.id)
      .maybeSingle();

    if (!callerProfile || !["admin", "superviseur", "call_center"].includes(callerProfile.role)) {
      return new Response(JSON.stringify({ error: "Rôle insuffisant" }), {
        status: 403,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const body = await req.json();
    const { full_name, phone, email, agent_login_id, pin_code, role, web_password } = body;

    if (!phone || !agent_login_id || !pin_code) {
      return new Response(JSON.stringify({ error: "phone, agent_login_id et pin_code requis" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    let sms_sent = false;
    let email_sent = false;
    let sms_error: string | undefined;
    let email_error: string | undefined;

    // === SMS via Twilio direct API ===
    const twilioSid = Deno.env.get("TWILIO_ACCOUNT_SID");
    const twilioToken = Deno.env.get("TWILIO_AUTH_TOKEN");

    if (twilioSid && twilioToken) {
      const normalizedPhone = normalizePhone(phone);

      // Validate prefix before attempting to send
      if (!isValidPhonePrefix(normalizedPhone)) {
        sms_error = `Préfixe téléphonique non pris en charge : ${normalizedPhone.substring(0, 5)}... Seul +243 (RDC) est accepté.`;
        console.warn("SMS blocked — invalid prefix:", normalizedPhone);
      } else {
        // Get a Twilio phone number to send from
        const authB64 = btoa(`${twilioSid}:${twilioToken}`);

        // First get available numbers
        const numbersRes = await fetch(
          `https://api.twilio.com/2010-04-01/Accounts/${twilioSid}/IncomingPhoneNumbers.json?PageSize=1`,
          { headers: { Authorization: `Basic ${authB64}` } }
        );
        const numbersData = await numbersRes.json();
        const fromNumber = numbersData?.incoming_phone_numbers?.[0]?.phone_number;

        if (fromNumber) {
          const smsBody = `PABX Étoile Bleue — Vos accès :\nID: ${agent_login_id}\nCode: ${pin_code}${web_password ? `\nMot de passe web: ${web_password}` : ""}\n\nConnectez-vous sur l'application mobile avec ces identifiants.`;

          const smsRes = await fetch(
            `https://api.twilio.com/2010-04-01/Accounts/${twilioSid}/Messages.json`,
            {
              method: "POST",
              headers: {
                Authorization: `Basic ${authB64}`,
                "Content-Type": "application/x-www-form-urlencoded",
              },
              body: new URLSearchParams({
                To: normalizedPhone,
                From: fromNumber,
                Body: smsBody,
              }),
            }
          );
          const smsData = await smsRes.json();
          sms_sent = smsRes.ok && !!smsData.sid;
          if (!sms_sent) {
            sms_error = smsData?.message || "Erreur Twilio inconnue";
            console.error("Twilio SMS error:", JSON.stringify(smsData));
          }
        } else {
          sms_error = "Aucun numéro Twilio configuré. Configurez un numéro dans votre compte Twilio.";
          console.warn("No Twilio phone number available — SMS not sent.");
        }
      }
    } else {
      sms_error = "Twilio non configuré (clés manquantes).";
    }

    // === Email via Resend (test mode: onboarding@resend.dev) ===
    // Double mode: uses Resend test domain now; switch FROM_EMAIL to a verified domain when ready
    const resendKey = Deno.env.get("RESEND_API_KEY");
    const FROM_EMAIL = "PABX Étoile Bleue <onboarding@resend.dev>"; // TODO: Switch to verified domain e.g. "PABX Étoile Bleue <noreply@polele.co>"
    
    if (resendKey && email) {
      const roleLabel = role === "call_center" ? "Opérateur Call Center"
        : role === "superviseur" ? "Superviseur"
        : role === "secouriste" ? "Secouriste"
        : role === "volontaire" ? "Volontaire"
        : role || "Agent";

      const htmlBody = `
<!DOCTYPE html>
<html>
<head><meta charset="utf-8"></head>
<body style="font-family: 'IBM Plex Sans', Arial, sans-serif; background: #161616; color: #f4f4f4; padding: 32px;">
  <div style="max-width: 480px; margin: 0 auto; background: #262626; border-radius: 8px; padding: 32px; border: 1px solid #393939;">
    <h1 style="font-size: 20px; margin: 0 0 8px; color: #78a9ff;">PABX Étoile Bleue</h1>
    <p style="font-size: 13px; color: #a8a8a8; margin: 0 0 24px;">Vos identifiants d'accès</p>
    
    <div style="background: #161616; border-radius: 4px; padding: 16px; margin-bottom: 16px;">
      <p style="font-size: 11px; color: #a8a8a8; margin: 0 0 4px;">Rôle</p>
      <p style="font-size: 14px; margin: 0; color: #f4f4f4;">${roleLabel}</p>
    </div>
    
    <div style="background: #161616; border-radius: 4px; padding: 16px; margin-bottom: 16px;">
      <p style="font-size: 11px; color: #a8a8a8; margin: 0 0 4px;">Identifiant Agent (ID)</p>
      <p style="font-size: 24px; font-family: 'IBM Plex Mono', monospace; margin: 0; color: #42be65; letter-spacing: 4px;">${agent_login_id}</p>
    </div>
    
    <div style="background: #161616; border-radius: 4px; padding: 16px; margin-bottom: 16px;">
      <p style="font-size: 11px; color: #a8a8a8; margin: 0 0 4px;">Code PIN</p>
      <p style="font-size: 24px; font-family: 'IBM Plex Mono', monospace; margin: 0; color: #42be65; letter-spacing: 4px;">${pin_code}</p>
    </div>
    
    ${web_password ? `
    <div style="background: #161616; border-radius: 4px; padding: 16px; margin-bottom: 16px;">
      <p style="font-size: 11px; color: #a8a8a8; margin: 0 0 4px;">Mot de passe web</p>
      <p style="font-size: 16px; font-family: 'IBM Plex Mono', monospace; margin: 0; color: #42be65;">${web_password}</p>
      <p style="font-size: 11px; color: #da1e28; margin: 8px 0 0;">Vous devrez changer ce mot de passe à la première connexion.</p>
    </div>
    ` : ""}
    
    <p style="font-size: 12px; color: #a8a8a8; margin: 24px 0 0; border-top: 1px solid #393939; padding-top: 16px;">
      Conservez ces identifiants en lieu sûr. Ne les partagez avec personne.
    </p>
  </div>
</body>
</html>`;

      const emailRes = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${resendKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: FROM_EMAIL,
          to: [email],
          subject: `Vos identifiants d'accès — ${full_name || "Agent"}`,
          html: htmlBody,
        }),
      });
      email_sent = emailRes.ok;
      if (!email_sent) {
        const errData = await emailRes.text();
        email_error = `Resend: ${errData}`;
        console.error("Resend error:", errData);
      }
    } else if (!resendKey) {
      email_error = email ? "Resend non configuré (clé API manquante)." : undefined;
    }

    return new Response(JSON.stringify({ sms_sent, email_sent, sms_error, email_error }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err: any) {
    console.error("send-credentials error:", err);
    return new Response(JSON.stringify({ error: err.message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
