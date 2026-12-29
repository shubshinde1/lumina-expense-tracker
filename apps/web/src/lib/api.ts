import axios from "axios";
import { getApiBaseUrl } from "./apiBase";
import { safeJsonParse } from "./entityUtils";
import { clearLegacyOfflineCaches } from "./offline";

const api = axios.create({
  baseURL: getApiBaseUrl(),
  timeout: 20000,
});

api.interceptors.request.use((config) => {
  if (typeof window !== "undefined") {
    const cached = safeJsonParse<{ token?: string } | null>(localStorage.getItem("lumina_user"), null);
    if (cached?.token) {
      config.headers.Authorization = `Bearer ${cached.token}`;
    }
  }
  return config;
});

// Single clean auth interceptor — NO fake offline responses or dual localStorage queue!
let isRedirectingToLogin = false;

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const requestUrl = String(error.config?.url || "");
    const isAuthAttempt =
      requestUrl.includes("/auth/login") ||
      requestUrl.includes("/auth/register") ||
      requestUrl.includes("/auth/reset") ||
      requestUrl.includes("/auth/logout") ||
      requestUrl.includes("/transactions/delete-all");

    if (error.response?.status === 401 && !isAuthAttempt && typeof window !== "undefined") {
      if (!isRedirectingToLogin) {
        isRedirectingToLogin = true;
        localStorage.removeItem("lumina_user");
        clearLegacyOfflineCaches();
        try {
          const { luminaDB } = await import("./db");
          await luminaDB.clearAll();
        } catch {}
        window.location.href = "/";
      }
    }
    return Promise.reject(error);
  }
);

export default api;
