import axios from "axios";
import { getApiBaseUrl } from "./apiBase";
import { isCapacitorNative } from "./entityUtils";

export type RefreshResult =
  | { status: "ok"; data: any }
  | { status: "unauthorized" }
  | { status: "network_error" };

type TokenListener = (token: string | null, profile?: any) => void;

let inMemoryAccessToken: string | null = null;
let refreshPromise: Promise<RefreshResult> | null = null;
const listeners = new Set<TokenListener>();

export function getAccessToken(): string | null {
  return inMemoryAccessToken;
}

export function setAccessToken(token: string | null, profile?: any): void {
  inMemoryAccessToken = token;
  listeners.forEach((cb) => {
    try {
      cb(token, profile);
    } catch {}
  });
}

export function clearAccessToken(): void {
  inMemoryAccessToken = null;
  listeners.forEach((cb) => {
    try {
      cb(null);
    } catch {}
  });
}

export function onAccessTokenChange(cb: TokenListener): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

/**
 * Single-flight refresh against POST /api/auth/refresh.
 * - On Web/Admin: uses the HttpOnly cookie (never touches JS storage for refresh token).
 * - On Capacitor Android native: also sends X-Client-Type: mobile and the encrypted
 *   refreshToken from Android Keystore (`SecurePrefs`) so cross-site WebView reloads
 *   and background SMS sync keep working reliably.
 */
export function refreshAccessToken(): Promise<RefreshResult> {
  if (refreshPromise) return refreshPromise;

  refreshPromise = (async (): Promise<RefreshResult> => {
    try {
      const native = isCapacitorNative();
      const headers: Record<string, string> = {};
      const body: Record<string, string> = {};

      if (native) {
        headers["X-Client-Type"] = "mobile";
        try {
          const { registerPlugin } = await import("@capacitor/core");
          const LuminaBridge = registerPlugin<any>("LuminaBridge");
          const res = await LuminaBridge.getRefreshToken();
          if (res?.refreshToken) {
            body.refreshToken = res.refreshToken;
          }
        } catch {}
      }

      const response = await axios.post(
        `${getApiBaseUrl()}/auth/refresh`,
        body,
        { withCredentials: true, headers, timeout: 15000 }
      );
      const data = response.data || {};
      const nextToken = data.accessToken || data.token;
      if (!nextToken || typeof nextToken !== "string") {
        clearAccessToken();
        return { status: "unauthorized" };
      }

      if (native) {
        try {
          const { registerPlugin } = await import("@capacitor/core");
          const LuminaBridge = registerPlugin<any>("LuminaBridge");
          await LuminaBridge.setTokens({
            accessToken: nextToken,
            refreshToken: data.refreshToken || null,
          });
        } catch {}
      }

      setAccessToken(nextToken, data);
      return { status: "ok", data };
    } catch (err: any) {
      const status = err?.response?.status;
      if (status === 401 || status === 403) {
        clearAccessToken();
        return { status: "unauthorized" };
      }
      // Network error / offline / 5xx — do NOT wipe local offline state
      return { status: "network_error" };
    } finally {
      refreshPromise = null;
    }
  })();

  return refreshPromise;
}
