import { create } from "zustand";
import { safeJsonParse, isCapacitorNative } from "@/lib/entityUtils";
import { clearLegacyOfflineCaches } from "@/lib/offline";
import {
  clearAccessToken,
  getAccessToken,
  onAccessTokenChange,
  refreshAccessToken,
  setAccessToken,
} from "@/lib/authToken";

export interface User {
  _id: string;
  name: string;
  email: string;
  plan: string;
  role: string;
  timezone?: string;
  settings?: {
    autoOpenKeyboard: boolean;
    smsParserActive?: boolean;
  };
  /** Transient — stripped before persisting to localStorage */
  token?: string;
  accessToken?: string;
  refreshToken?: string;
}

interface AuthState {
  user: User | null;
  accessToken: string | null;
  authReady: boolean;
  setUser: (user: User) => void;
  bootstrapSession: () => Promise<void>;
  logout: () => Promise<void>;
}

const stripTokens = (raw: User): User => {
  const { token: _t, accessToken: _at, refreshToken: _rt, ...profile } = raw;
  return profile;
};

const getCachedProfile = (): User | null => {
  if (typeof window === "undefined") return null;
  const cached = safeJsonParse<User | null>(localStorage.getItem("lumina_user"), null);
  if (cached?._id) {
    // Strip any legacy token that may have been persisted previously
    const profile = stripTokens(cached);
    if ("token" in cached || "accessToken" in cached) {
      localStorage.setItem("lumina_user", JSON.stringify(profile));
    }
    import("../lib/db").then(({ luminaDB }) => {
      luminaDB.ensureUserScope(profile._id).catch(() => {});
    });
    return profile;
  }
  return null;
};

async function syncNativeSession(user: User | null, token: string | null, refreshToken: string | null = null) {
  try {
    if (!isCapacitorNative()) return;
    const { registerPlugin } = await import("@capacitor/core");
    const LuminaBridge = registerPlugin<any>("LuminaBridge");
    if (user && token) {
      const { getApiBaseUrl } = await import("../lib/apiBase");
      await LuminaBridge.saveUserSession({
        token,
        ...(refreshToken ? { refreshToken } : {}),
        email: user.email,
        apiUrl: getApiBaseUrl(),
        smsParserActive: user.settings?.smsParserActive !== false,
      });
    } else if (!user) {
      await LuminaBridge.clearUserSession();
    }
  } catch (err) {
    console.warn("Native session sync skipped:", err);
  }
}

let bootstrapInFlight: Promise<void> | null = null;

export const useAuthStore = create<AuthState>((set, get) => ({
  user: getCachedProfile(),
  accessToken: getAccessToken(),
  authReady: false,

  setUser: (rawUser) => {
    const token = rawUser.accessToken || rawUser.token || getAccessToken();
    const refreshToken = rawUser.refreshToken || null;
    const profile = stripTokens(rawUser);

    if (typeof window !== "undefined") {
      localStorage.setItem("lumina_user", JSON.stringify(profile));
      clearLegacyOfflineCaches();
    }
    import("../lib/db").then(({ luminaDB }) => {
      luminaDB.ensureUserScope(profile._id).catch(() => {});
    });
    setAccessToken(token, profile);
    syncNativeSession(profile, token, refreshToken);
    set({ user: profile, accessToken: token, authReady: true });
  },

  bootstrapSession: async () => {
    if (get().authReady) return;
    if (bootstrapInFlight) return bootstrapInFlight;

    bootstrapInFlight = (async () => {
      const cached = get().user || getCachedProfile();
      const existingToken = getAccessToken();

      if (existingToken && cached) {
        set({ user: cached, accessToken: existingToken, authReady: true });
        return;
      }

      // If offline with a cached profile, let user browse local ledger immediately
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        set({ user: cached, accessToken: null, authReady: true });
        return;
      }

      const result = await refreshAccessToken();
      if (result.status === "ok") {
        const profile = stripTokens(result.data as User);
        const token = result.data.accessToken || result.data.token || null;
        const refreshToken = result.data.refreshToken || null;
        if (typeof window !== "undefined") {
          localStorage.setItem("lumina_user", JSON.stringify(profile));
          clearLegacyOfflineCaches();
        }
        import("../lib/db").then(({ luminaDB }) => {
          luminaDB.ensureUserScope(profile._id).catch(() => {});
        });
        syncNativeSession(profile, token, refreshToken);
        set({ user: profile, accessToken: token, authReady: true });
        return;
      }

      if (result.status === "network_error" && cached) {
        // Backend unreachable / transient error — keep offline access to local ledger
        set({ user: cached, accessToken: null, authReady: true });
        return;
      }

      // Unauthorized (missing/expired/revoked refresh cookie) — clear local session
      if (typeof window !== "undefined") {
        localStorage.removeItem("lumina_user");
      }
      clearLegacyOfflineCaches();
      try {
        const { luminaDB } = await import("../lib/db");
        await luminaDB.clearAll();
      } catch {}
      await syncNativeSession(null, null);
      clearAccessToken();
      set({ user: null, accessToken: null, authReady: true });
    })().finally(() => {
      bootstrapInFlight = null;
    });

    return bootstrapInFlight;
  },

  logout: async () => {
    try {
      const { default: api } = await import("../lib/api");
      await api.post("/auth/logout");
    } catch {}

    clearAccessToken();
    if (typeof window !== "undefined") {
      localStorage.removeItem("lumina_user");
    }
    clearLegacyOfflineCaches();

    try {
      const { luminaDB } = await import("../lib/db");
      await luminaDB.clearAll();
    } catch {}

    await syncNativeSession(null, null);
    set({ user: null, accessToken: null, authReady: true });
  },
}));

// Keep Zustand store synced when the Axios 401 interceptor silently rotates the access token
if (typeof window !== "undefined") {
  onAccessTokenChange((nextToken, profile) => {
    const current = useAuthStore.getState();
    if (profile?._id) {
      const clean = stripTokens(profile as User);
      localStorage.setItem("lumina_user", JSON.stringify(clean));
      if (nextToken !== current.accessToken || clean._id !== current.user?._id) {
        useAuthStore.setState({ user: clean, accessToken: nextToken });
      }
      if (nextToken) {
        syncNativeSession(clean, nextToken);
      }
      return;
    }
    if (nextToken !== current.accessToken) {
      useAuthStore.setState({ accessToken: nextToken });
    }
  });
}
