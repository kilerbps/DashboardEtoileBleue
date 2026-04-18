import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

/* ------------------------------------------------------------------ */
/*  JWT / OAuth helpers for FCM v1                                     */
/* ------------------------------------------------------------------ */

function base64url(buf: ArrayBuffer): string {
  return btoa(String.fromCharCode(...new Uint8Array(buf)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

type FirebaseServiceAccount = {
  client_email: string;
  private_key: string;
  token_uri: string;
  project_id: string;
};

function readFirstEnv(...names: string[]): string {
  for (const name of names) {
    const value = Deno.env.get(name)?.trim();
    if (value) return value;
  }
  return "";
}

function buildServiceAccountFromSplitSecrets(): FirebaseServiceAccount | null {
  const privateKeySource = readFirstEnv("FIREBASE_PRIVATE_KEY", "GOOGLE_PRIVATE_KEY");
  const client_email = readFirstEnv("FIREBASE_CLIENT_EMAIL", "FIREBASE_SERVICE_ACCOUNT_EMAIL", "GOOGLE_CLIENT_EMAIL");
  const project_id = readFirstEnv("FIREBASE_PROJECT_ID", "GOOGLE_PROJECT_ID");
  const token_uri = readFirstEnv("FIREBASE_TOKEN_URI", "GOOGLE_TOKEN_URI") || "https://oauth2.googleapis.com/token";
  if (!privateKeySource || !client_email || !project_id) return null;
  let private_key = privateKeySource;
  if (!private_key.includes("-----BEGIN")) {
    try { private_key = atob(private_key); } catch { /* keep as-is */ }
  }
  private_key = private_key.replace(/\\n/g, "\n");
  return { client_email, private_key, token_uri, project_id };
}

function extractJsonFromSecret(raw: string): FirebaseServiceAccount {
  const cleaned = raw.replace(/^["']+|["']+$/g, "").trim();
  let parsed: any;
  try { parsed = JSON.parse(cleaned); } catch {
    try { parsed = JSON.parse(atob(cleaned)); } catch { throw new Error("Cannot parse SA"); }
  }
  if (!parsed.client_email || !parsed.private_key || !parsed.project_id) throw new Error("Incomplete SA");
  return {
    client_email: parsed.client_email,
    private_key: parsed.private_key.replace(/\\n/g, "\n"),
    token_uri: parsed.token_uri || "https://oauth2.googleapis.com/token",
    project_id: parsed.project_id,
  };
}

async function importPrivateKey(pem: string): Promise<CryptoKey> {
  const pemContents = pem.replace(/-----BEGIN PRIVATE KEY-----/, "").replace(/-----END PRIVATE KEY-----/, "").replace(/\s+/g, "");
  const binaryDer = Uint8Array.from(atob(pemContents), c => c.charCodeAt(0));
  return crypto.subtle.importKey("pkcs8", binaryDer, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
}

async function getAccessToken(sa: FirebaseServiceAccount): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: "RS256", typ: "JWT" };
  const claims = { iss: sa.client_email, scope: "https://www.googleapis.com/auth/firebase.messaging", aud: sa.token_uri, iat: now, exp: now + 3600 };
  const enc = new TextEncoder();
  const headerB64 = base64url(enc.encode(JSON.stringify(header)));
  const claimsB64 = base64url(enc.encode(JSON.stringify(claims)));
  const unsigned = `${headerB64}.${claimsB64}`;
  const key = await importPrivateKey(sa.private_key);
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, enc.encode(unsigned));
  const jwt = `${unsigned}.${base64url(sig)}`;
  const res = await fetch(sa.token_uri, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: `grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer&assertion=${jwt}`,
  });
  const data = await res.json();
  if (!data.access_token) throw new Error("No access_token: " + JSON.stringify(data));
  return data.access_token;
}

/* ------------------------------------------------------------------ */
/*  Main handler                                                       */
/* ------------------------------------------------------------------ */

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const body = await req.json();
    const record = body?.record ?? body;
    const dispatch_id = record?.id;
    const incident_id = record?.incident_id;
    const unit_id = record?.unit_id;
    const rescuer_id = record?.rescuer_id;

    if (!dispatch_id || !unit_id) {
      return new Response(
        JSON.stringify({ error: "dispatch_id and unit_id required" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const supabase = createClient(supabaseUrl, serviceRoleKey);

    // Get incident title for notification
    let incidentTitle = "Intervention urgente";
    if (incident_id) {
      const { data: incident } = await supabase
        .from("incidents")
        .select("title, reference, caller_name, type, priority")
        .eq("id", incident_id)
        .maybeSingle();
      if (incident) {
        incidentTitle = incident.title || incidentTitle;
      }
    }

    // Find the rescuer(s) assigned to this unit
    // First try direct rescuer_id, then fallback to unit members
    const targetUserIds: string[] = [];

    if (rescuer_id) {
      targetUserIds.push(rescuer_id);
    }

    // Also get all users assigned to this unit
    const { data: unitMembers } = await supabase
      .from("users_directory")
      .select("auth_user_id, fcm_token, first_name, last_name")
      .eq("assigned_unit_id", unit_id)
      .not("fcm_token", "is", null);

    const tokensToNotify: Array<{ fcm_token: string; name: string; auth_user_id: string }> = [];

    if (unitMembers) {
      for (const member of unitMembers) {
        if (member.fcm_token && !tokensToNotify.some(t => t.auth_user_id === member.auth_user_id)) {
          tokensToNotify.push({
            fcm_token: member.fcm_token,
            name: `${member.first_name || ""} ${member.last_name || ""}`.trim(),
            auth_user_id: member.auth_user_id,
          });
        }
      }
    }

    if (tokensToNotify.length === 0) {
      console.log(`No FCM tokens found for unit ${unit_id}`);
      return new Response(
        JSON.stringify({ sent: false, reason: "no_tokens" }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Get Firebase service account
    const saJson = Deno.env.get("FIREBASE_SERVICE_ACCOUNT_KEY");
    let serviceAccount: FirebaseServiceAccount | null = null;
    if (saJson) {
      try { serviceAccount = extractJsonFromSecret(saJson); } catch {
        serviceAccount = buildServiceAccountFromSplitSecrets();
      }
    } else {
      serviceAccount = buildServiceAccountFromSplitSecrets();
    }

    if (!serviceAccount) {
      return new Response(
        JSON.stringify({ sent: false, reason: "push_not_configured" }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const accessToken = await getAccessToken(serviceAccount);
    const projectId = serviceAccount.project_id;
    const fcmUrl = `https://fcm.googleapis.com/v1/projects/${projectId}/messages:send`;

    const title = "🚨 Nouvelle mission assignée";
    const notifBody = `${incidentTitle} — Consultez les détails dans l'application.`;

    const results: Array<{ name: string; success: boolean; error?: string }> = [];

    for (const target of tokensToNotify) {
      const fcmPayload = {
        message: {
          token: target.fcm_token,
          data: {
            type: "dispatch_assigned",
            dispatchId: dispatch_id,
            incidentId: incident_id || "",
            unitId: unit_id,
            notificationTitle: title,
            notificationBody: notifBody,
            timestamp: String(Date.now()),
          },
          android: {
            priority: "high" as const,
            notification: {
              title,
              body: notifBody,
              channel_id: "dispatch_alerts",
              icon: "ic_notification",
              sound: "alarm",
            },
          },
          apns: {
            headers: { "apns-priority": "10" },
            payload: {
              aps: {
                alert: { title, body: notifBody },
                sound: "alarm.caf",
                "content-available": 1,
                "mutable-content": 1,
              },
            },
          },
        },
      };

      try {
        const fcmRes = await fetch(fcmUrl, {
          method: "POST",
          headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
          body: JSON.stringify(fcmPayload),
        });
        const fcmData = await fcmRes.json();

        if (fcmRes.ok) {
          console.log(`Dispatch push sent to ${target.name} (${target.auth_user_id})`);
          results.push({ name: target.name, success: true });
        } else {
          console.error(`FCM error for ${target.name}:`, fcmData);
          results.push({ name: target.name, success: false, error: fcmData?.error?.message });
        }
      } catch (e) {
        console.error(`FCM fetch error for ${target.name}:`, e);
        results.push({ name: target.name, success: false, error: e instanceof Error ? e.message : "Unknown" });
      }
    }

    return new Response(
      JSON.stringify({ sent: true, results }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err) {
    console.error("send-dispatch-unit-push error:", err);
    return new Response(
      JSON.stringify({ sent: false, reason: "internal_error", detail: err instanceof Error ? err.message : "Unknown" }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
