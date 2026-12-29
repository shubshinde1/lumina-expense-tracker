export const IST_TIMEZONE = "Asia/Kolkata";

export function formatDateIST(date: string | Date, options: Intl.DateTimeFormatOptions = {}) {
  const d = typeof date === "string" ? new Date(date) : date;
  return d.toLocaleDateString("en-IN", {
    timeZone: IST_TIMEZONE,
    ...options,
  });
}

export function formatTimeIST(date: string | Date, options: Intl.DateTimeFormatOptions = {}) {
  const d = typeof date === "string" ? new Date(date) : date;
  return d.toLocaleTimeString("en-IN", {
    timeZone: IST_TIMEZONE,
    ...options,
  });
}

/**
 * Returns YYYY-MM-DD key in IST for any date.
 */
export function getDateKeyIST(date: Date | string = new Date()): string {
  const d = typeof date === "string" ? new Date(date) : date;
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: IST_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

export function getTodayIST(): string {
  return getDateKeyIST(new Date());
}

export function getYesterdayIST(): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - 1);
  return getDateKeyIST(d);
}

/**
 * Consistent IST-based time filter shared across History and Analytics views.
 */
export function matchesTimeFilterIST(
  txDateInput: string | Date,
  timeFilter: "all" | "week" | "month" | "quarter" | "year" | "custom" | "exact_date",
  options: { selectedDate?: Date; customStart?: string; customEnd?: string } = {}
): boolean {
  if (timeFilter === "all") return true;

  const txKey = getDateKeyIST(txDateInput);
  const nowKey = getTodayIST();
  const [nowY, nowM, nowD] = nowKey.split("-").map(Number);

  if (timeFilter === "exact_date") {
    if (!options.selectedDate) return true;
    return txKey === getDateKeyIST(options.selectedDate);
  }

  if (timeFilter === "week") {
    const weekAgo = new Date(Date.UTC(nowY, nowM - 1, nowD - 7));
    const weekAgoKey = weekAgo.toISOString().slice(0, 10);
    return txKey >= weekAgoKey;
  }

  if (timeFilter === "month") {
    const monthPrefix = `${String(nowY).padStart(4, "0")}-${String(nowM).padStart(2, "0")}`;
    return txKey.startsWith(monthPrefix);
  }

  if (timeFilter === "quarter") {
    const quarterAgo = new Date(Date.UTC(nowY, nowM - 4, nowD));
    const quarterAgoKey = quarterAgo.toISOString().slice(0, 10);
    return txKey >= quarterAgoKey;
  }

  if (timeFilter === "year") {
    return txKey.startsWith(`${String(nowY).padStart(4, "0")}-`);
  }

  if (timeFilter === "custom") {
    if (options.customStart && txKey < options.customStart) return false;
    if (options.customEnd && txKey > options.customEnd) return false;
    return true;
  }

  return true;
}

/**
 * Converts a date to YYYY-MM-DDTHH:mm in IST for <input type="datetime-local">.
 * Uses hourCycle: 'h23' so midnight is always "00" (never "24").
 */
export function toLocalDateTimeLocal(date: Date | string): string {
  const d = typeof date === "string" ? new Date(date) : date;
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: IST_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(d);

  const getPart = (type: string) => parts.find((p) => p.type === type)?.value || "";
  return `${getPart("year")}-${getPart("month")}-${getPart("day")}T${getPart("hour")}:${getPart("minute")}`;
}

export function fromLocalDateTimeLocal(dateTimeStr: string): Date {
  if (!dateTimeStr) return new Date();
  return new Date(`${dateTimeStr}:00+05:30`);
}

export function isSameDayIST(d1: Date | string, d2: Date | string): boolean {
  return getDateKeyIST(d1) === getDateKeyIST(d2);
}

export function getStartOfMonthIST(date: Date = new Date()): Date {
  const [y, m] = getDateKeyIST(date).split("-").map(Number);
  return new Date(y, m - 1, 1);
}
