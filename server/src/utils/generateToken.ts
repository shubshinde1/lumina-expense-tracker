import crypto from "crypto";
import jwt from "jsonwebtoken";
import { env } from "../config/env";

export const generateAccessToken = (id: string, sessionId: string, tokenVersion = 0): string => {
  return jwt.sign({ id, sessionId, tokenVersion, type: "access" }, env.jwtSecret, {
    expiresIn: env.accessTokenExpiresIn as jwt.SignOptions["expiresIn"],
  });
};

// Alias kept for backward compatibility
export const generateToken = generateAccessToken;

export const generateRefreshSecret = (): string => {
  return crypto.randomBytes(48).toString("base64url");
};

export const hashRefreshToken = (rawSecret: string): string => {
  return crypto.createHash("sha256").update(rawSecret).digest("hex");
};

export const formatRefreshCookieValue = (userId: string, sessionId: string, rawSecret: string): string => {
  return `${userId}.${sessionId}.${rawSecret}`;
};

export const parseRefreshCookieValue = (
  value: string | undefined
): { userId: string; sessionId: string; rawSecret: string } | null => {
  if (!value || typeof value !== "string") return null;
  const firstDot = value.indexOf(".");
  if (firstDot <= 0) return null;
  const secondDot = value.indexOf(".", firstDot + 1);
  if (secondDot <= firstDot + 1 || secondDot >= value.length - 1) return null;

  const userId = value.slice(0, firstDot).trim();
  const sessionId = value.slice(firstDot + 1, secondDot).trim();
  const rawSecret = value.slice(secondDot + 1).trim();
  if (!userId || !sessionId || !rawSecret) return null;
  return { userId, sessionId, rawSecret };
};
