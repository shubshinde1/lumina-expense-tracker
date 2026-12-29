import { env } from "../config/env";

const DATE_ONLY_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;

export function resolveTimezone(tz?: unknown): string {
  if (typeof tz !== "string" || !tz.trim()) {
    return env.defaultTimezone;
  }
  try {
    Intl.DateTimeFormat("en-US", { timeZone: tz.trim() }).format(new Date());
    return tz.trim();
  } catch {
    return env.defaultTimezone;
  }
}

/**
 * Returns the UTC offset in milliseconds for a given IANA timezone at a given UTC instant.
 * Example: Asia/Kolkata -> +19800000 (+05:30).
 */
function getTimezoneOffsetMs(utcDate: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(utcDate);

  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value || 0);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return asUtc - utcDate.getTime();
}

/**
 * Converts a YYYY-MM-DD calendar date in `timeZone` into exact UTC start/end Date bounds.
 * Prevents OS host timezone (e.g., Oregon/UTC on Render) from shifting day boundaries.
 */
export function getDayBoundsInTimezone(
  dateInput: string,
  timeZone: string,
  bound: "start" | "end"
): Date | null {
  const trimmed = dateInput.trim();
  const match = DATE_ONLY_REGEX.exec(trimmed);

  if (match) {
    const year = Number(match[1]);
    const month = Number(match[2]) - 1;
    const day = Number(match[3]);
    const localMs =
      bound === "start"
        ? Date.UTC(year, month, day, 0, 0, 0, 0)
        : Date.UTC(year, month, day, 23, 59, 59, 999);
    const roughUtc = new Date(localMs);
    const offset1 = getTimezoneOffsetMs(roughUtc, timeZone);
    const adjusted = new Date(localMs - offset1);
    const offset2 = getTimezoneOffsetMs(adjusted, timeZone);
    return new Date(localMs - offset2);
  }

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed;
}

export function buildDateRangeFilter(
  startDate?: unknown,
  endDate?: unknown,
  tz?: unknown
): { $gte?: Date; $lte?: Date } | null {
  const timeZone = resolveTimezone(tz);
  const filter: { $gte?: Date; $lte?: Date } = {};

  if (typeof startDate === "string" && startDate.trim()) {
    const start = getDayBoundsInTimezone(startDate, timeZone, "start");
    if (start) filter.$gte = start;
  }

  if (typeof endDate === "string" && endDate.trim()) {
    const end = getDayBoundsInTimezone(endDate, timeZone, "end");
    if (end) filter.$lte = end;
  }

  return Object.keys(filter).length > 0 ? filter : null;
}

export function parseUpdatedSince(value: unknown): Date | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const raw = String(value).trim();
  if (!raw) return null;

  if (/^\d+$/.test(raw)) {
    const ms = Number(raw);
    if (!Number.isFinite(ms) || ms < 0) return null;
    return new Date(ms);
  }

  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed;
}
