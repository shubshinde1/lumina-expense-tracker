import { create } from "zustand";
import { safeJsonParse, isCapacitorNative } from "@/lib/entityUtils";
import { clearLegacyOfflineCaches } from "@/lib/offline";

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
  token: string;
}

interface AuthState {
  user: User | null;
  setUser: (user: User) => void;
  logout: () => Promise<void>;
}

const getCachedUser = (): User | null => {
  if (typeof window === "undefined") return null;
  const cached = safeJsonParse<User | null>(localStorage.getItem("lumina_user"), null);
  if (cached?._id && cached?.token) {
    import("../lib/db").then(({ luminaDB }) => {
      luminaDB.ensureUserScope(cached._id).catch(() => {});
    });
    return cached;
  }
  return null;
};

async function syncNativeSession(user: User | null) {
  try {
    if (!isCapacitorNative()) return;
    const { registerPlugin } = await import("@capacitor/core");
    const LuminaBridge = registerPlugin<any>("LuminaBridge");
    if (user) {
      const { getApiBaseUrl } = await import("../lib/apiBase");
      await LuminaBridge.saveUserSession({
        token: user.token,
        email: user.email,
        apiUrl: getApiBaseUrl(),
        smsParserActive: user.settings?.smsParserActive !== false,
      });
    } else {
      await LuminaBridge.clearUserSession();
    }
  } catch (err) {
    console.warn("Native session sync skipped:", err);
  }
}

export const useAuthStore = create<AuthState>((set) => ({
  user: getCachedUser(),
  setUser: (user) => {
    if (typeof window !== "undefined") {
      localStorage.setItem("lumina_user", JSON.stringify(user));
      clearLegacyOfflineCaches();
    }
    import("../lib/db").then(({ luminaDB }) => {
      luminaDB.ensureUserScope(user._id).catch(() => {});
    });
    syncNativeSession(user);
    set({ user });
  },
  logout: async () => {
    // Best-effort server session revocation before clearing local token
    try {
      const { default: api } = await import("../lib/api");
      await api.post("/auth/logout");
    } catch {}

    if (typeof window !== "undefined") {
      localStorage.removeItem("lumina_user");
    }
    clearLegacyOfflineCaches();

    try {
      const { luminaDB } = await import("../lib/db");
      await luminaDB.clearAll();
    } catch {}

    await syncNativeSession(null);
    set({ user: null });
  },
}));
