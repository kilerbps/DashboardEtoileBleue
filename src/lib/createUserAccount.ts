import {
  FunctionsFetchError,
  FunctionsHttpError,
  FunctionsRelayError,
} from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";

interface CreateUserPayload {
  email: string;
  full_name: string;
  role?: string;
  structure_id?: string;
}

interface CreateUserResponse {
  success?: boolean;
  user_id?: string;
  password?: string;
  email_sent?: boolean;
  resend_id?: string | null;
  error?: string;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function getActiveAccessToken() {
  const [{ data: sessionData }, { data: userData, error: userError }] = await Promise.all([
    supabase.auth.getSession(),
    supabase.auth.getUser(),
  ]);

  const accessToken = sessionData.session?.access_token;

  if (userError || !userData.user || !accessToken) {
    throw new Error("Session expirée. Reconnectez-vous puis réessayez.");
  }

  return accessToken;
}

async function parseFunctionError(error: unknown) {
  if (error instanceof FunctionsHttpError) {
    try {
      const body = await error.context.json();
      if (typeof body?.error === "string" && body.error.trim()) {
        return body.error;
      }
    } catch {
      // Ignore JSON parsing failures and fall back to status-based message.
    }

    return `Erreur serveur (${error.context.status})`;
  }

  if (error instanceof FunctionsRelayError || error instanceof FunctionsFetchError) {
    return "Impossible de joindre le service de création de compte.";
  }

  if (error instanceof Error && error.message) {
    return error.message;
  }

  return "Erreur inconnue lors de la création du compte.";
}

export async function invokeCreateUser(payload: CreateUserPayload): Promise<CreateUserResponse> {
  const accessToken = await getActiveAccessToken();

  try {
    const { data, error } = await supabase.functions.invoke("create-user", {
      body: payload,
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    });

    if (error) {
      throw error;
    }

    if (data?.error) {
      throw new Error(data.error);
    }

    return data ?? {};
  } catch (error) {
    throw new Error(await parseFunctionError(error));
  }
}

export async function waitForUserDirectoryEntry(authUserId: string, attempts = 10, delayMs = 250) {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const { data, error } = await supabase
      .from("users_directory")
      .select("id")
      .eq("auth_user_id", authUserId)
      .maybeSingle();

    if (error) {
      throw error;
    }

    if (data?.id) {
      return data;
    }

    await sleep(delayMs);
  }

  throw new Error("Le profil utilisateur n'a pas été créé à temps.");
}