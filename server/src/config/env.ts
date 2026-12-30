import { config } from "dotenv";
config({ override: true });

const requiredEnv = (name: string): string => {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
};

const parseCorsOrigins = (): string[] => {
  const raw = process.env.CORS_ORIGINS?.trim();
  if (raw) {
    return raw
      .split(",")
      .map((origin) => origin.trim())
      .filter(Boolean);
  }
  return [
    "http://localhost:3000",
    "http://localhost:3001",
    "http://localhost",
    "https://localhost",
    "capacitor://localhost",
    "ionic://localhost",
  ];
};

export const env = {
  nodeEnv: process.env.NODE_ENV || "development",
  isProduction: process.env.NODE_ENV === "production",
  port: Number(process.env.PORT) || 5001,
  mongodbUri: process.env.MONGODB_URI?.trim() || "mongodb://localhost:27017/lumina_expense_tracker",
  jwtSecret: requiredEnv("JWT_SECRET"),
  jwtExpiresIn: process.env.JWT_EXPIRES_IN?.trim() || "30d",
  accessTokenExpiresIn: process.env.ACCESS_TOKEN_EXPIRES_IN?.trim() || "15m",
  refreshTokenTtlMs: Number(process.env.REFRESH_TOKEN_TTL_MS) || 30 * 24 * 60 * 60 * 1000,
  refreshCookieName: process.env.REFRESH_COOKIE_NAME?.trim() || "wealthy_rt",
  refreshCookiePath: "/api/auth",
  refreshCookieSameSite: (process.env.NODE_ENV === "production" ? "none" : "lax") as "none" | "lax" | "strict",
  refreshCookieSecure: process.env.NODE_ENV === "production",
  defaultTimezone: process.env.DEFAULT_TIMEZONE?.trim() || "Asia/Kolkata",
  geminiApiKey: process.env.GEMINI_API_KEY?.trim() || "",
  resendApiKey: process.env.RESEND_API_KEY?.trim() || "",
  smtpHost: process.env.SMTP_HOST?.trim() || "",
  smtpPort: Number(process.env.SMTP_PORT) || 587,
  smtpUser: process.env.SMTP_USER?.trim() || "",
  smtpPass: process.env.SMTP_PASS?.trim() || "",
  resendFromAuth: process.env.RESEND_FROM_AUTH?.trim() || "Wealthy Security <security@vsenv.space>",
  resendFromUpdates: process.env.RESEND_FROM_UPDATES?.trim() || "Wealthy <updates@vsenv.space>",
  corsOrigins: parseCorsOrigins(),
  maxActiveSessions: 3,
  otpTtlSeconds: 120,
  otpMaxAttempts: 5,
  idempotencyTtlMs: 48 * 60 * 60 * 1000,
};
