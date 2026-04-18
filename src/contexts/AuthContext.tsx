/**
 * AuthContext — Authentification opérateur via Lovable Cloud (Supabase)
 * Unifié sur users_directory
 */

import { createContext, useContext, useState, useEffect, useCallback, type ReactNode } from "react";
import { supabase } from "@/integrations/supabase/client";

export interface OperatorProfile {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  role: "regulateur" | "superviseur" | "admin" | "operateur";
  poste: string;
  matricule: string;
  phone: string;
  avatar?: string;
  dateJoined: Date;
  userId: string;
}

interface AuthState {
  isAuthenticated: boolean;
  operator: OperatorProfile | null;
  loading: boolean;
  mustChangePassword: boolean;
  login: (email: string, password: string) => Promise<boolean>;
  logout: () => void;
  updateProfile: (data: Partial<OperatorProfile>) => void;
  changePassword: (current: string, newPwd: string) => Promise<boolean>;
  clearMustChangePassword: () => void;
}

const AuthContext = createContext<AuthState>({
  isAuthenticated: false,
  operator: null,
  loading: true,
  mustChangePassword: false,
  login: async () => false,
  logout: () => {},
  updateProfile: () => {},
  changePassword: async () => false,
  clearMustChangePassword: () => {},
});

const dirRoleMap: Record<string, OperatorProfile["role"]> = {
  admin: "admin",
  call_center: "operateur",
  superviseur: "superviseur",
};

function mapDirectoryProfile(row: any, email: string): OperatorProfile {
  return {
    id: row.id,
    userId: row.auth_user_id,
    firstName: row.first_name || "",
    lastName: row.last_name || "",
    email: email || row.email || "",
    role: dirRoleMap[row.role] || "operateur",
    poste: "Poste Central",
    matricule: row.matricule || "—",
    phone: row.phone || "",
    avatar: row.photo_url || undefined,
    dateJoined: new Date(row.created_at),
  };
}

async function fetchProfile(userId: string, email: string): Promise<{ profile: OperatorProfile | null; mustChange: boolean }> {
  const { data, error } = await supabase
    .from("users_directory")
    .select("*")
    .eq("auth_user_id", userId)
    .maybeSingle();

  if (error || !data) {
    console.warn("[Auth] Profile not found in users_directory for user:", userId, error);
    return { profile: null, mustChange: false };
  }
  return { profile: mapDirectoryProfile(data, email), mustChange: !!data.must_change_password };
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [operator, setOperator] = useState<OperatorProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [mustChangePassword, setMustChangePassword] = useState(false);

  useEffect(() => {
    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      async (event, session) => {
        // Changement d'état d'authentification géré
        if (session?.user) {
          setIsAuthenticated(true);
          setTimeout(async () => {
            const { profile, mustChange } = await fetchProfile(session.user.id, session.user.email || "");
            if (profile) {
              setOperator(profile);
              setMustChangePassword(mustChange);
              await supabase.from("users_directory").update({ status: "online", last_seen_at: new Date().toISOString() } as any).eq("auth_user_id", session.user.id);
            }
            setLoading(false);
          }, 0);
        } else {
          setIsAuthenticated(false);
          setOperator(null);
          setMustChangePassword(false);
          setLoading(false);
        }
      }
    );

    supabase.auth.getSession().then(async ({ data: { session } }) => {
      if (session?.user) {
        setIsAuthenticated(true);
        const { profile, mustChange } = await fetchProfile(session.user.id, session.user.email || "");
        if (profile) {
          setOperator(profile);
          setMustChangePassword(mustChange);
          await supabase.from("users_directory").update({ status: "online", last_seen_at: new Date().toISOString() } as any).eq("auth_user_id", session.user.id);
        }
      }
      setLoading(false);
    });

    const heartbeat = setInterval(async () => {
      const { data: { session } } = await supabase.auth.getSession();
      if (session?.user) {
        await supabase.from("users_directory").update({ last_seen_at: new Date().toISOString() } as any).eq("auth_user_id", session.user.id);
      }
    }, 30000);

    return () => { subscription.unsubscribe(); clearInterval(heartbeat); };
  }, []);

  const login = useCallback(async (email: string, password: string): Promise<boolean> => {
    try {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) {
        console.error("[Auth] Login error:", error.message);
        return false;
      }
      return true;
    } catch (err) {
      console.error("[Auth] Login exception:", err);
      return false;
    }
  }, []);

  const logout = useCallback(async () => {
    if (operator) {
      await supabase.from("users_directory").update({ status: "offline", is_on_call: false } as any).eq("auth_user_id", operator.userId);
    }
    await supabase.auth.signOut();
    setIsAuthenticated(false);
    setOperator(null);
    setMustChangePassword(false);
  }, [operator]);

  const updateProfile = useCallback(async (data: Partial<OperatorProfile>) => {
    if (!operator) return;
    const updates: any = {};
    if (data.firstName) updates.first_name = data.firstName;
    if (data.lastName) updates.last_name = data.lastName;
    if (data.phone) updates.phone = data.phone;
    if (data.avatar) updates.photo_url = data.avatar;
    if (data.matricule) updates.matricule = data.matricule;

    const { error } = await supabase
      .from("users_directory")
      .update(updates)
      .eq("id", operator.id);

    if (!error) {
      setOperator(prev => prev ? { ...prev, ...data } : null);
    }
  }, [operator]);

  const changePassword = useCallback(async (_current: string, newPwd: string): Promise<boolean> => {
    const { error } = await supabase.auth.updateUser({ password: newPwd });
    return !error;
  }, []);

  const clearMustChangePassword = useCallback(() => {
    setMustChangePassword(false);
  }, []);

  return (
    <AuthContext.Provider value={{ isAuthenticated, operator, loading, mustChangePassword, login, logout, updateProfile, changePassword, clearMustChangePassword }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
