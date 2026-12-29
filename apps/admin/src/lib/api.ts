export function getAdminApiBaseUrl(): string {
  return process.env.NEXT_PUBLIC_API_URL || "http://localhost:5001/api";
}

export function getAdminServerHealthUrl(): string {
  return getAdminApiBaseUrl().replace(/\/api\/?$/, "") + "/health";
}

export async function apiFetch(endpoint: string, options: RequestInit = {}) {
  const token = typeof window !== "undefined" ? localStorage.getItem("admin_token") : null;

  const headers = {
    "Content-Type": "application/json",
    ...(token && { Authorization: `Bearer ${token}` }),
    ...options.headers,
  };

  const response = await fetch(`${getAdminApiBaseUrl()}${endpoint}`, {
    ...options,
    headers,
  });

  if (response.status === 401 || response.status === 403) {
    if (typeof window !== "undefined") {
      localStorage.removeItem("admin_token");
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
  const token = typeof window !== "undefined" ? localStorage.getItem("admin_token") : null;
  if (token) {
    try {
      await fetch(`${getAdminApiBaseUrl()}/auth/logout`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
    } catch {}
  }
  if (typeof window !== "undefined") {
    localStorage.removeItem("admin_token");
  }
}
