import { Response } from "express";
import { env } from "../config/env";

export const parseCookies = (cookieHeader?: string): Record<string, string> => {
  const cookies: Record<string, string> = {};
  if (!cookieHeader) return cookies;

  const pairs = cookieHeader.split(";");
  for (const pair of pairs) {
    const idx = pair.indexOf("=");
    if (idx === -1) continue;
    const key = pair.slice(0, idx).trim();
    const rawValue = pair.slice(idx + 1).trim();
    if (!key) continue;
    try {
      cookies[key] = decodeURIComponent(rawValue);
    } catch {
      cookies[key] = rawValue;
    }
  }
  return cookies;
};

const formatSameSite = (value: "none" | "lax" | "strict"): string => {
  if (value === "none") return "None";
  if (value === "strict") return "Strict";
  return "Lax";
};

const appendSetCookie = (res: Response, cookieStr: string) => {
  const existing = res.getHeader("Set-Cookie");
  if (!existing) {
    res.setHeader("Set-Cookie", cookieStr);
    return;
  }
  if (Array.isArray(existing)) {
    res.setHeader("Set-Cookie", [...existing.map(String), cookieStr]);
    return;
  }
  res.setHeader("Set-Cookie", [String(existing), cookieStr]);
};

export const setRefreshCookie = (res: Response, tokenValue: string, ttlMs = env.refreshTokenTtlMs) => {
  const maxAgeSec = Math.max(0, Math.floor(ttlMs / 1000));
  const expires = new Date(Date.now() + ttlMs).toUTCString();
  const parts = [
    `${env.refreshCookieName}=${encodeURIComponent(tokenValue)}`,
    `Path=${env.refreshCookiePath}`,
    `Max-Age=${maxAgeSec}`,
    `Expires=${expires}`,
    "HttpOnly",
    `SameSite=${formatSameSite(env.refreshCookieSameSite)}`,
  ];
  if (env.refreshCookieSecure) {
    parts.push("Secure");
  }
  appendSetCookie(res, parts.join("; "));
};

export const clearRefreshCookie = (res: Response) => {
  const parts = [
    `${env.refreshCookieName}=`,
    `Path=${env.refreshCookiePath}`,
    "Max-Age=0",
    "Expires=Thu, 01 Jan 1970 00:00:00 GMT",
    "HttpOnly",
    `SameSite=${formatSameSite(env.refreshCookieSameSite)}`,
  ];
  if (env.refreshCookieSecure) {
    parts.push("Secure");
  }
  appendSetCookie(res, parts.join("; "));
};
