import axios from "axios";
import { getApiBaseUrl } from "./apiBase";
import { getAccessToken, refreshAccessToken, clearAccessToken } from "./authToken";
import { isCapacitorNative } from "./entityUtils";
import { clearLegacyOfflineCaches } from "./offline";

const api = axios.create({
  baseURL: getApiBaseUrl(),
  timeout: 20000,
  withCredentials: true,
});

api.interceptors.request.use((config) => {
  const token = getAccessToken();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  if (isCapacitorNative()) {
    config.headers["X-Client-Type"] = "mobile";
  }
  return config;
});

let isRedirectingToLogin = false;

async function forceLogoutToLogin() {
  if (isRedirectingToLogin || typeof window === "undefined") return;
  isRedirectingToLogin = true;
  clearAccessToken();
  localStorage.removeItem("lumina_user");
  clearLegacyOfflineCaches();
  try {
    const { luminaDB } = await import("./db");
    await luminaDB.clearAll();
  } catch {}
  window.location.href = "/";
}

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config as any;
    const requestUrl = String(originalRequest?.url || "");
    const isAuthAttempt =
      requestUrl.includes("/auth/login") ||
      requestUrl.includes("/auth/register") ||
      requestUrl.includes("/auth/reset") ||
      requestUrl.includes("/auth/refresh") ||
      requestUrl.includes("/auth/logout") ||
      requestUrl.includes("/transactions/delete-all");

    if (
      error.response?.status === 401 &&
      !isAuthAttempt &&
      originalRequest &&
      !originalRequest._retry &&
      typeof window !== "undefined"
    ) {
      originalRequest._retry = true;
      const result = await refreshAccessToken();

      if (result.status === "ok") {
        const nextToken = result.data.accessToken || result.data.token;
        originalRequest.headers = originalRequest.headers || {};
        originalRequest.headers.Authorization = `Bearer ${nextToken}`;
        return api(originalRequest);
      }

      if (result.status === "unauthorized") {
        await forceLogoutToLogin();
      }
    }

    return Promise.reject(error);
  }
);

export default api;
