import { createContext, ReactNode, useContext, useEffect, useMemo, useState } from "react";
// @ts-expect-error The Supabase client is supplied by the existing JavaScript integration.
import { supabase, supabaseConfigurationError } from "../../lib/supabase.js";
// @ts-expect-error The authentication adapter is shared with the Node test suite.
import { createAuthService } from "../../services/authService.js";

type StaffProfile = {
  id: string;
  role: "admin" | "super_admin";
  displayName: string;
  permissions: string[];
};

type Session = {
  access_token: string;
  user?: { email?: string };
};

type AdminAuthValue = {
  loading: boolean;
  token: string;
  profile: StaffProfile | null;
  error: string;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
};

const apiUrl = import.meta.env.VITE_API_URL || "http://localhost:3000";
const AdminAuthContext = createContext<AdminAuthValue | null>(null);
const authService = createAuthService(supabase) as {
  signIn(email: string, password: string): Promise<Session>;
  restoreSession(): Promise<Session | null>;
  signOut(): Promise<void>;
  onAuthStateChange(callback: (session: Session | null) => void): () => void;
};

async function loadStaff(token: string): Promise<StaffProfile> {
  const response = await fetch(`${apiUrl}/api/admin/session`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || "La session Admin est refusée.");
  return payload as StaffProfile;
}

export function AdminAuthProvider({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [token, setToken] = useState("");
  const [profile, setProfile] = useState<StaffProfile | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    const unsubscribe = supabaseConfigurationError
      ? () => undefined
      : authService.onAuthStateChange(async (session) => {
          if (!active) return;
          if (!session) {
            setToken("");
            setProfile(null);
            return;
          }
          try {
            const staff = await loadStaff(session.access_token);
            if (!active) return;
            setToken(session.access_token);
            setProfile(staff);
            setError("");
          } catch (reason) {
            await authService.signOut().catch(() => undefined);
            if (active) {
              setToken("");
              setProfile(null);
              setError(reason instanceof Error ? reason.message : "La session Admin est refusée.");
            }
          }
        });
    async function restore() {
      if (supabaseConfigurationError) {
        if (active) setError(supabaseConfigurationError);
        if (active) setLoading(false);
        return;
      }
      try {
        const session = await authService.restoreSession();
        if (!session) return;
        const staff = await loadStaff(session.access_token);
        if (!active) return;
        setToken(session.access_token);
        setProfile(staff);
      } catch (reason) {
        await authService.signOut().catch(() => undefined);
        if (active) {
          setError(
            reason instanceof Error ? reason.message : "La restauration de session a échoué.",
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    restore();
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  async function login(email: string, password: string) {
    setLoading(true);
    setError("");
    try {
      if (supabaseConfigurationError) throw new Error(supabaseConfigurationError);
      const session = await authService.signIn(email, password);
      const staff = await loadStaff(session.access_token);
      setToken(session.access_token);
      setProfile(staff);
    } catch (reason) {
      await authService.signOut().catch(() => undefined);
      setToken("");
      setProfile(null);
      const message = reason instanceof Error ? reason.message : "Connexion impossible.";
      setError(message);
      throw reason;
    } finally {
      setLoading(false);
    }
  }

  async function logout() {
    setLoading(true);
    setError("");
    try {
      await authService.signOut();
    } finally {
      setToken("");
      setProfile(null);
      setLoading(false);
    }
  }

  const value = useMemo(
    () => ({ loading, token, profile, error, login, logout }),
    [loading, token, profile, error],
  );

  return <AdminAuthContext.Provider value={value}>{children}</AdminAuthContext.Provider>;
}

export function useAdminAuth() {
  const value = useContext(AdminAuthContext);
  if (!value) throw new Error("useAdminAuth must be used inside AdminAuthProvider.");
  return value;
}

export type { StaffProfile };
