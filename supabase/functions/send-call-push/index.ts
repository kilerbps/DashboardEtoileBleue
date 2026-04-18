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

function tryParseJson<T>(value: string): T | null {
  try {
    return JSON.parse(value) as T;
  } catch {
    return null;
  }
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
    if (value) {
      return value;
    }
  }

  return "";
}

function buildServiceAccountFromSplitSecrets(rawPrivateKey?: string | null): FirebaseServiceAccount | null {
  const privateKeySource = rawPrivateKey || readFirstEnv(
    "FIREBASE_PRIVATE_KEY",
    "GOOGLE_PRIVATE_KEY"
  );

  const client_email = readFirstEnv(
    "FIREBASE_CLIENT_EMAIL",
    "FIREBASE_SERVICE_ACCOUNT_EMAIL",
    "GOOGLE_CLIENT_EMAIL",
    "GOOGLE_SERVICE_ACCOUNT_EMAIL"
  );

  const project_id = readFirstEnv("FIREBASE_PROJECT_ID", "GOOGLE_PROJECT_ID");
  const token_uri = readFirstEnv("FIREBASE_TOKEN_URI", "GOOGLE_TOKEN_URI") || "https://oauth2.googleapis.com/token";

  if (!privateKeySource || !client_email || !project_id) {
    return null;
  }

  try {
    return coerceServiceAccount({
      client_email,
      private_key: normalizePrivateKeyValue(privateKeySource),
      project_id,
      token_uri,
    });
  } catch {
    return null;
  }
}

function normalizeSecretString(value: string): string {
  return value
    .replace(/```json\s*/gi, "")
    .replace(/```\s*/g, "")
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .trim();
}

function stripWrappingQuotes(value: string): string {
  const trimmed = value.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1).trim();
  }

  return trimmed;
}

function escapeControlCharactersInJsonStrings(value: string): string {
  let result = "";
  let inString = false;
  let isEscaped = false;

  for (const char of value) {
    if (isEscaped) {
      result += char;
      isEscaped = false;
      continue;
    }

    if (char === "\\") {
      result += char;
      isEscaped = true;
      continue;
    }

    if (char === '"') {
      result += char;
      inString = !inString;
      continue;
    }

    if (inString) {
      if (char === "\n") {
        result += "\\n";
        continue;
      }

      if (char === "\r") {
        result += "\\r";
        continue;
      }

      if (char === "\t") {
        result += "\\t";
        continue;
      }
    }

    if (/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/.test(char)) {
      result += inString ? " " : "";
      continue;
    }

    result += char;
  }

  return result;
}

function tryDecodeBase64Json(value: string): string | null {
  const trimmed = stripWrappingQuotes(value)
    .replace(/^data:application\/json;base64,/i, "")
    .replace(/^base64[:,]\s*/i, "")
    .replace(/\s+/g, "")
    .trim();

  if (!trimmed || !/^[A-Za-z0-9+/=_-]+$/.test(trimmed)) {
    return null;
  }

  try {
    const normalized = trimmed.replace(/-/g, "+").replace(/_/g, "/");
    const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=");
    const decoded = atob(padded);
    return decoded.includes("{") ? decoded : null;
  } catch {
    return null;
  }
}

function tryDecodeUriComponentJson(value: string): string | null {
  const trimmed = stripWrappingQuotes(value).trim();

  if (!/%7B|%7D|%22|%0A|%0D/i.test(trimmed)) {
    return null;
  }

  try {
    const decoded = decodeURIComponent(trimmed);
    return decoded.includes("{") ? decoded : null;
  } catch {
    return null;
  }
}

function cleanupLooseValue(value: string): string {
  return stripWrappingQuotes(value)
    .replace(/,$/, "")
    .trim();
}

function normalizePrivateKeyValue(value: string): string {
  return cleanupLooseValue(value)
    .replace(/\r\n/g, "\n")
    .replace(/\\r\\n/g, "\n")
    .replace(/\\n/g, "\n")
    .trim();
}

function extractLooseField(raw: string, keys: string[]): string | null {
  const normalized = normalizeSecretString(raw);

  for (const key of keys) {
    const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const patterns = [
      new RegExp(`["']?${escapedKey}["']?\\s*[:=]\\s*"([^"\\r\\n]+)"`, "i"),
      new RegExp(`["']?${escapedKey}["']?\\s*[:=]\\s*'([^'\\r\\n]+)'`, "i"),
      new RegExp(`["']?${escapedKey}["']?\\s*[:=]\\s*([^\\r\\n,}]+)`, "i"),
    ];

    for (const pattern of patterns) {
      const match = normalized.match(pattern);
      if (match?.[1]) {
        return cleanupLooseValue(match[1]);
      }
    }
  }

  return null;
}

function extractLoosePrivateKey(raw: string): string | null {
  const normalized = normalizeSecretString(raw);

  const pemMatch = normalized.match(/-----BEGIN PRIVATE KEY-----[\s\S]+?-----END PRIVATE KEY-----/i);
  if (pemMatch?.[0]) {
    return normalizePrivateKeyValue(pemMatch[0]);
  }

  const quotedMatch = normalized.match(/["']?(?:private_key|privateKey)["']?\s*[:=]\s*(["'])([\s\S]+?)\1/i);
  if (quotedMatch?.[2]) {
    return normalizePrivateKeyValue(quotedMatch[2]);
  }

  const inlineMatch = normalized.match(/["']?(?:private_key|privateKey)["']?\s*[:=]\s*([^\r\n]+)/i);
  if (inlineMatch?.[1]) {
    return normalizePrivateKeyValue(inlineMatch[1]);
  }

  return null;
}

function extractServiceAccountFromLooseText(raw: string): FirebaseServiceAccount | null {
  const client_email = extractLooseField(raw, ["client_email", "clientEmail"]);
  const private_key = extractLoosePrivateKey(raw);
  const token_uri = extractLooseField(raw, ["token_uri", "tokenUri"]) || "https://oauth2.googleapis.com/token";
  const project_id = extractLooseField(raw, ["project_id", "projectId"]) || Deno.env.get("FIREBASE_PROJECT_ID")?.trim() || "";

  if (!client_email || !private_key || !project_id) {
    return null;
  }

  return coerceServiceAccount({ client_email, private_key, token_uri, project_id });
}

function collectObjectCandidates(
  value: Record<string, unknown>,
  pushCandidate: (value?: string | null) => void
) {
  for (const [key, nested] of Object.entries(value)) {
    if (typeof nested === "string") {
      pushCandidate(nested);
      pushCandidate(escapeControlCharactersInJsonStrings(nested));
      if (/json|credential|account|service/i.test(key)) {
        pushCandidate(stripWrappingQuotes(nested));
      }
      continue;
    }

    if (nested && typeof nested === "object" && !Array.isArray(nested)) {
      try {
        pushCandidate(JSON.stringify(nested));
      } catch {
        // Ignore unserializable nested data
      }
      continue;
    }

    if (Array.isArray(nested)) {
      for (const item of nested) {
        if (item && typeof item === "object" && !Array.isArray(item)) {
          try {
            pushCandidate(JSON.stringify(item));
          } catch {
            // Ignore unserializable nested array data
          }
        }
      }
    }
  }
}

function describeSecretFormat(raw: string) {
  const normalized = normalizeSecretString(raw);
  const stripped = stripWrappingQuotes(normalized);

  return {
    length: stripped.length,
    hasJsonBraces: stripped.includes("{") && stripped.includes("}"),
    hasPemBlock: /BEGIN PRIVATE KEY/i.test(stripped),
    hasClientEmailField: /(client_email|clientEmail)/i.test(stripped),
    hasProjectIdField: /(project_id|projectId)/i.test(stripped),
    looksBase64: /^[A-Za-z0-9+/=_\s-]+$/.test(stripped),
    looksUrlEncoded: /%7B|%7D|%22|%0A|%0D/i.test(stripped),
  };
}

function resolveServiceAccountObject(value: Record<string, unknown>): Record<string, unknown> {
  const nestedKeys = [
    "service_account",
    "serviceAccount",
    "firebase_service_account",
    "firebaseServiceAccount",
    "credentials",
  ];

  for (const key of nestedKeys) {
    const nested = value[key];
    if (nested && typeof nested === "object" && !Array.isArray(nested)) {
      return nested as Record<string, unknown>;
    }
  }

  return value;
}

function coerceServiceAccount(value: Record<string, unknown>): FirebaseServiceAccount {
  const serviceAccount = resolveServiceAccountObject(value);
  const client_email = typeof serviceAccount.client_email === "string" ? serviceAccount.client_email.trim() : "";
  const private_key = typeof serviceAccount.private_key === "string"
    ? serviceAccount.private_key.replace(/\r\n/g, "\n").replace(/\\n/g, "\n").trim()
    : "";
  const token_uri = typeof serviceAccount.token_uri === "string" && serviceAccount.token_uri.trim()
    ? serviceAccount.token_uri.trim()
    : "https://oauth2.googleapis.com/token";
  const project_id = typeof serviceAccount.project_id === "string" && serviceAccount.project_id.trim()
    ? serviceAccount.project_id.trim()
    : Deno.env.get("FIREBASE_PROJECT_ID")?.trim() || "";

  if (!client_email || !private_key || !token_uri || !project_id) {
    throw new Error("FIREBASE_SERVICE_ACCOUNT_KEY is missing required fields");
  }

  return { client_email, private_key, token_uri, project_id };
}

function extractJsonFromSecret(raw: string): FirebaseServiceAccount {
  const seen = new Set<string>();
  const candidates: string[] = [];

  const pushCandidate = (value?: string | null) => {
    if (!value) return;
    const normalized = normalizeSecretString(value);
    if (!normalized || seen.has(normalized)) return;
    seen.add(normalized);
    candidates.push(normalized);
  };

  pushCandidate(raw);

  for (const candidate of candidates) {
    const direct = tryParseJson<unknown>(candidate);
    if (direct && typeof direct === "object" && !Array.isArray(direct)) {
      try {
        return coerceServiceAccount(direct as Record<string, unknown>);
      } catch {
        collectObjectCandidates(direct as Record<string, unknown>, pushCandidate);
      }
    }

    if (Array.isArray(direct)) {
      for (const item of direct) {
        if (item && typeof item === "object" && !Array.isArray(item)) {
          try {
            return coerceServiceAccount(item as Record<string, unknown>);
          } catch {
            collectObjectCandidates(item as Record<string, unknown>, pushCandidate);
          }
        }
      }
    }

    if (typeof direct === "string") {
      pushCandidate(direct);
      pushCandidate(escapeControlCharactersInJsonStrings(direct));
    }

    const stripped = stripWrappingQuotes(candidate);
    if (stripped !== candidate) {
      pushCandidate(stripped);
      pushCandidate(escapeControlCharactersInJsonStrings(stripped));
    }

    const escapedControls = escapeControlCharactersInJsonStrings(candidate);
    if (escapedControls !== candidate) {
      pushCandidate(escapedControls);
    }

    const firstBrace = candidate.indexOf("{");
    const lastBrace = candidate.lastIndexOf("}");
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      const jsonSlice = candidate.slice(firstBrace, lastBrace + 1);
      pushCandidate(jsonSlice);
      pushCandidate(escapeControlCharactersInJsonStrings(jsonSlice));
    }

    const decodedBase64 = tryDecodeBase64Json(candidate);
    if (decodedBase64) {
      pushCandidate(decodedBase64);
      pushCandidate(escapeControlCharactersInJsonStrings(decodedBase64));
    }

    const decodedUri = tryDecodeUriComponentJson(candidate);
    if (decodedUri) {
      pushCandidate(decodedUri);
      pushCandidate(escapeControlCharactersInJsonStrings(decodedUri));
    }

    const looseServiceAccount = extractServiceAccountFromLooseText(candidate);
    if (looseServiceAccount) {
      return looseServiceAccount;
    }

    pushCandidate(
      candidate
        .replace(/^["']|["']$/g, "")
        .replace(/\\"/g, '"')
        .replace(/,\s*}/g, "}")
        .replace(/,\s*]/g, "]")
        .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "")
    );
  }

  const splitSecretAccount = buildServiceAccountFromSplitSecrets(raw);
  if (splitSecretAccount) {
    return splitSecretAccount;
  }

  throw new Error("Unable to parse FIREBASE_SERVICE_ACCOUNT_KEY as JSON");
}

async function importPrivateKey(pem: string): Promise<CryptoKey> {
  const b64 = pem
    .replace(/-----BEGIN PRIVATE KEY-----/, "")
    .replace(/-----END PRIVATE KEY-----/, "")
    .replace(/\s/g, "");
  const binary = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  return crypto.subtle.importKey(
    "pkcs8",
    binary.buffer,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"]
  );
}

async function createSignedJwt(
  serviceAccount: FirebaseServiceAccount
): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: "RS256", typ: "JWT" };
  const payload = {
    iss: serviceAccount.client_email,
    sub: serviceAccount.client_email,
    aud: serviceAccount.token_uri,
    iat: now,
    exp: now + 3600,
    scope: "https://www.googleapis.com/auth/firebase.messaging",
  };

  const enc = new TextEncoder();
  const input = `${base64url(enc.encode(JSON.stringify(header)).buffer)}.${base64url(enc.encode(JSON.stringify(payload)).buffer)}`;
  const key = await importPrivateKey(serviceAccount.private_key);
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, enc.encode(input));
  return `${input}.${base64url(sig)}`;
}

async function getAccessToken(
  serviceAccount: FirebaseServiceAccount
): Promise<string> {
  const jwt = await createSignedJwt(serviceAccount);
  const res = await fetch(serviceAccount.token_uri, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: `grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=${jwt}`,
  });
  if (!res.ok) {
    const txt = await res.text();
    throw new Error(`Token exchange failed: ${res.status} ${txt}`);
  }
  const data = await res.json();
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
    // Support both direct call and DB webhook/trigger format
    const record = body?.record ?? body;
    const citizen_id = record?.citizen_id;
    const channel_name = record?.channel_name;
    const caller_name = record?.caller_name;
    const call_id = record?.call_id ?? record?.id;
    const call_type = record?.call_type === "video" ? "video" : "audio";
    const has_video = record?.has_video === true || call_type === "video";

    if (!citizen_id || !channel_name) {
      return new Response(
        JSON.stringify({ error: "citizen_id and channel_name required" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Get citizen FCM token
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const supabase = createClient(supabaseUrl, serviceRoleKey);

    const { data: user, error: userErr } = await supabase
      .from("users_directory")
      .select("fcm_token, first_name, last_name")
      .eq("auth_user_id", citizen_id)
      .maybeSingle();

    if (userErr) {
      console.error("DB error:", userErr);
      return new Response(
        JSON.stringify({ sent: false, reason: "db_error", detail: userErr.message }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (!user?.fcm_token) {
      console.log(`No FCM token for citizen ${citizen_id}`);
      return new Response(
        JSON.stringify({ sent: false, reason: "no_token" }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Parse service account & get access token
    const saJson = Deno.env.get("FIREBASE_SERVICE_ACCOUNT_KEY");
    let serviceAccount: FirebaseServiceAccount | null = null;

    if (!saJson) {
      serviceAccount = buildServiceAccountFromSplitSecrets();

      if (!serviceAccount) {
        console.error("Missing Firebase push configuration", {
          hasProjectId: Boolean(Deno.env.get("FIREBASE_PROJECT_ID")?.trim()),
        });
        return new Response(
          JSON.stringify({ sent: false, reason: "push_not_configured", detail: "Missing Firebase service account configuration" }),
          { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
    }

    if (!saJson && serviceAccount) {
      console.warn("Using split Firebase service account configuration");
    }

    if (!saJson && !serviceAccount) {
      return new Response(
        JSON.stringify({ sent: false, reason: "push_not_configured" }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (!serviceAccount && saJson) {
      try {
        serviceAccount = extractJsonFromSecret(saJson);
      } catch (parseError) {
        serviceAccount = buildServiceAccountFromSplitSecrets(saJson);

        if (!serviceAccount) {
          console.error("Invalid FIREBASE_SERVICE_ACCOUNT_KEY format", {
            error: parseError instanceof Error ? parseError.message : "parse_failed",
            diagnostics: describeSecretFormat(saJson),
          });
          return new Response(
            JSON.stringify({ sent: false, reason: "push_not_configured", detail: "Invalid Firebase service account configuration" }),
            { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }
      }
    }

    if (!serviceAccount) {
      return new Response(
        JSON.stringify({ sent: false, reason: "push_not_configured" }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    let accessToken: string;
    try {
      accessToken = await getAccessToken(serviceAccount);
    } catch (tokenError) {
      console.error("Firebase access token error:", tokenError);
      return new Response(
        JSON.stringify({ sent: false, reason: "push_auth_failed", detail: tokenError instanceof Error ? tokenError.message : "token_failed" }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Send FCM v1 data message
    const projectId = serviceAccount.project_id;
    const fcmUrl = `https://fcm.googleapis.com/v1/projects/${projectId}/messages:send`;

    const callerDisplayName = caller_name || "Opérateur";
    const notificationTitle = has_video ? "Appel vidéo entrant" : "Appel audio entrant";
    const notificationBody = `${callerDisplayName} vous appelle`;

    // DATA-ONLY message — no "notification" key at top level.
    // This ensures the app's FirebaseMessaging.onBackgroundMessage handler
    // is ALWAYS invoked, even when the app is killed/stopped.
    // The Flutter app uses flutter_callkit_incoming (or similar) to show
    // a full-screen ringing UI from the background handler.
    const fcmPayload = {
      message: {
        token: user.fcm_token,
        // NO "notification" key here — data-only message
        data: {
          type: "incoming_call",
          callId: call_id || "",
          channelName: channel_name,
          callerName: callerDisplayName,
          callType: call_type,
          hasVideo: String(has_video),
          // Include notification text so the app can build its own notification
          notificationTitle: notificationTitle,
          notificationBody: notificationBody,
          timestamp: String(Date.now()),
        },
        android: {
          priority: "high",
          ttl: "0s", // Deliver immediately, don't queue
          // NO notification block — keeps it data-only on Android
          // This bypasses Doze mode and wakes the app
        },
        apns: {
          headers: {
            "apns-priority": "10",        // Max priority
            "apns-push-type": "voip",     // VoIP push — wakes killed apps on iOS
            "apns-expiration": "0",       // Deliver now or discard
            "apns-topic": `${projectId}.voip`, // Required for VoIP pushes
          },
          payload: {
            aps: {
              "content-available": 1,     // Silent push + data
              sound: "ringtone.caf",      // Custom ringtone
            },
          },
        },
        // Web push fallback (for PWA if applicable)
        webpush: {
          headers: {
            Urgency: "high",
          },
        },
      },
    };

    const fcmRes = await fetch(fcmUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(fcmPayload),
    });

    const fcmData = await fcmRes.json();

    if (!fcmRes.ok) {
      console.error("FCM error:", fcmData);
      return new Response(
        JSON.stringify({ sent: false, reason: "fcm_error", detail: fcmData }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    console.log(`Push sent to ${user.first_name} ${user.last_name}:`, fcmData);
    return new Response(
      JSON.stringify({ sent: true, messageId: fcmData.name }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err) {
    console.error("send-call-push error:", err);
    return new Response(
      JSON.stringify({ sent: false, reason: "internal_error", detail: err instanceof Error ? err.message : "Unknown error" }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
