export function getAdminApiBaseUrl(): string {
  return process.env.NEXT_PUBLIC_API_URL || "http://localhost:5001/api";
}

export function getAdminServerHealthUrl(): string {
  return getAdminApiBaseUrl().replace(/\/api\/?$/, "") + "/health";
}

type AdminRefreshResult =
  | { status: "ok"; token: string; user: any }
  | { status: "unauthorized" }
  | { status: "network_error" };

let inMemoryAdminToken: string | null = null;
let refreshPromise: Promise<AdminRefreshResult> | null = null;

export function getAdminAccessToken(): string | null {
  return inMemoryAdminToken;
}

export function setAdminAccessToken(token: string | null): void {
  inMemoryAdminToken = token;
}

export function clearAdminAccessToken(): void {
  inMemoryAdminToken = null;
}

/**
 * Single-flight refresh against POST /api/auth/refresh using the HttpOnly cookie.
 */
export function refreshAdminToken(): Promise<AdminRefreshResult> {
  if (refreshPromise) return refreshPromise;

  refreshPromise = (async (): Promise<AdminRefreshResult> => {
    try {
      const response = await fetch(`${getAdminApiBaseUrl()}/auth/refresh`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
      });

      if (response.status === 401 || response.status === 403) {
        clearAdminAccessToken();
        return { status: "unauthorized" };
      }

      if (!response.ok) {
        return { status: "network_error" };
      }

      const data = await response.json().catch(() => ({}));
      const nextToken = data.accessToken || data.token;
      if (!nextToken || data.role !== "admin") {
        clearAdminAccessToken();
        return { status: "unauthorized" };
      }

      setAdminAccessToken(nextToken);
      return { status: "ok", token: nextToken, user: data };
    } catch {
      return { status: "network_error" };
    } finally {
      refreshPromise = null;
    }
  })();

  return refreshPromise;
}

export async function apiFetch(endpoint: string, options: RequestInit = {}, _retry = false): Promise<any> {
  const token = getAdminAccessToken();

  const headers = {
    "Content-Type": "application/json",
    ...(token && { Authorization: `Bearer ${token}` }),
    ...options.headers,
  };

  const response = await fetch(`${getAdminApiBaseUrl()}${endpoint}`, {
    ...options,
    credentials: "include",
    headers,
  });

  if (response.status === 401 && !_retry) {
    const refreshed = await refreshAdminToken();
    if (refreshed.status === "ok") {
      return apiFetch(endpoint, options, true);
    }
    if (refreshed.status === "unauthorized" && typeof window !== "undefined") {
      clearAdminAccessToken();
      window.location.href = "/";
    }
    throw new Error("Unauthorized");
  }

  if (response.status === 401 || response.status === 403) {
    if (typeof window !== "undefined") {
      clearAdminAccessToken();
      window.location.href = "/";
    }
    throw new Error("Unauthorized");
  }

  const contentType = response.headers.get("content-type") || "";
  const data = contentType.includes("application/json")
    ? await response.json().catch(() => ({}))
    : { message: await response.text().catch(() => "Unexpected server response") };

  if (!response.ok) {
    throw new Error(data.message || `Request failed with status ${response.status}`);
  }

  return data;
}

export async function adminLogout(): Promise<void> {
  const token = getAdminAccessToken();
  try {
    await fetch(`${getAdminApiBaseUrl()}/auth/logout`, {
      method: "POST",
      credentials: "include",
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    });
  } catch {}
  clearAdminAccessToken();
  if (typeof window !== "undefined") {
    localStorage.removeItem("admin_token");
  }
}
