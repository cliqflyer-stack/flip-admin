import React, { createContext, useContext, useEffect, useState } from "react";
import { toast } from "sonner";
import { fetchCurrentUser, loginUser, TOKEN_KEY, UNAUTHORIZED_EVENT } from "./api-client";

export interface AdminUser {
  email: string;
  name: string;
  role: string;
  avatarUrl?: string | undefined;
}

interface AuthContextType {
  user: AdminUser | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  login: (email: string, password: string) => Promise<{ success: boolean; error?: string }>;
  logout: () => void;
  /** Replaces the cached profile, and the token when the API issued a new one. */
  updateSession: (patch: Partial<AdminUser>, token?: string) => void;
}

const STORAGE_KEY = "flip_admin_session";

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AdminUser | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    const initAuth = async () => {
      try {
        const stored = localStorage.getItem(STORAGE_KEY);
        const token = localStorage.getItem(TOKEN_KEY);

        if (stored) {
          const parsed = JSON.parse(stored);
          setUser(parsed);
        }

        if (token) {
          try {
            const remoteUser = await fetchCurrentUser(token);
            if (!remoteUser.user || remoteUser.user.role !== "admin") {
              logout();
            } else {
              setUser({
                email: remoteUser.user.email,
                name: remoteUser.user.name,
                role: remoteUser.user.role,
                avatarUrl: remoteUser.user.avatarUrl ?? undefined,
              });
            }
          } catch (e) {
            console.warn("Session verification failed, logging out", e);
            logout();
          }
        }
      } catch (e) {
        console.warn("Failed to load admin session from storage", e);
      } finally {
        setIsLoading(false);
      }
    };

    initAuth();
  }, []);

  useEffect(() => {
    const onUnauthorized = () => {
      logout();
      // A fixed id keeps parallel failed requests from stacking toasts.
      toast.error("Your session has expired. Please sign in again.", { id: "session-expired" });
    };
    window.addEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
  }, []);

  const login = async (email: string, password: string): Promise<{ success: boolean; error?: string }> => {
    const cleanEmail = email.trim().toLowerCase();
    const cleanPass = password.trim();

    if (!cleanEmail || !cleanPass) {
      return { success: false, error: "Please enter both email and password." };
    }

    try {
      const res = await loginUser(cleanEmail, cleanPass, true);

      if (!res.user || res.user.role !== "admin") {
        return {
          success: false,
          error: "Access denied. Only administrators can log in to the admin platform.",
        };
      }

      const adminUser: AdminUser = {
        email: res.user.email,
        name: res.user.name || (cleanEmail.split("@")[0] ?? cleanEmail).replace(/[._-]/g, " "),
        role: "admin",
        avatarUrl: res.user.avatarUrl || `https://api.dicebear.com/7.x/avataaars/svg?seed=${cleanEmail}`,
      };

      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(adminUser));
        localStorage.setItem(TOKEN_KEY, res.token);
      } catch (e) {
        console.warn("Could not persist session", e);
      }

      setUser(adminUser);
      return { success: true };
    } catch (err: any) {
      return {
        success: false,
        error: err.message || "Invalid credentials. Please verify your email and password.",
      };
    }
  };

  const updateSession = (patch: Partial<AdminUser>, token?: string) => {
    setUser((current) => {
      if (!current) return current;
      const next = { ...current, ...patch };
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
        if (token) localStorage.setItem(TOKEN_KEY, token);
      } catch (e) {
        console.warn("Could not persist session", e);
      }
      return next;
    });
  };

  const logout = () => {
    try {
      localStorage.removeItem(STORAGE_KEY);
      localStorage.removeItem(TOKEN_KEY);
    } catch (e) {
      // ignore
    }
    setUser(null);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        isAuthenticated: !!user,
        isLoading,
        login,
        logout,
        updateSession,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}
