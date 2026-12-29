export function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function getEntityId(entity: any): string {
  if (!entity) return "";
  if (typeof entity === "string") return entity;
  return String(entity.id || entity._id || entity.server_id || "");
}

export function isCapacitorNative(): boolean {
  if (typeof window === "undefined") return false;
  return (
    window.location.origin.startsWith("capacitor://") ||
    window.location.origin.startsWith("ionic://") ||
    (window.location.hostname === "localhost" && !window.location.port)
  );
}

export function toEpochMs(value: unknown, fallback = Date.now()): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    if (/^\d+$/.test(value.trim())) return Number(value.trim());
    const parsed = new Date(value).getTime();
    if (!Number.isNaN(parsed)) return parsed;
  }
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value.getTime();
  return fallback;
}
