import mongoose from "mongoose";
import { BadRequestError } from "./errors";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const normalizeEmail = (email: unknown): string => {
  if (typeof email !== "string") return "";
  return email.trim().toLowerCase();
};

export const assertValidEmail = (email: unknown): string => {
  const normalized = normalizeEmail(email);
  if (!normalized || !EMAIL_REGEX.test(normalized) || normalized.length > 254) {
    throw new BadRequestError("Please provide a valid email address.", "INVALID_EMAIL");
  }
  return normalized;
};

export const assertNonEmptyString = (value: unknown, fieldName: string, maxLength = 200): string => {
  if (typeof value !== "string" || !value.trim()) {
    throw new BadRequestError(`${fieldName} is required.`, "VALIDATION_ERROR");
  }
  const trimmed = value.trim();
  if (trimmed.length > maxLength) {
    throw new BadRequestError(`${fieldName} must be at most ${maxLength} characters.`, "VALIDATION_ERROR");
  }
  return trimmed;
};

export const assertValidPassword = (password: unknown, fieldName = "Password"): string => {
  if (typeof password !== "string" || password.length < 6) {
    throw new BadRequestError(`${fieldName} must be at least 6 characters.`, "WEAK_PASSWORD");
  }
  if (password.length > 128) {
    throw new BadRequestError(`${fieldName} must be at most 128 characters.`, "VALIDATION_ERROR");
  }
  return password;
};

export const assertValidOtp = (otp: unknown): string => {
  if (typeof otp !== "string" || !/^\d{6}$/.test(otp.trim())) {
    throw new BadRequestError("A valid 6-digit OTP code is required.", "INVALID_OTP_FORMAT");
  }
  return otp.trim();
};

export const isValidObjectId = (id: unknown): id is string => {
  return typeof id === "string" && mongoose.Types.ObjectId.isValid(id) && new mongoose.Types.ObjectId(id).toString() === id;
};

export const assertObjectId = (id: unknown, fieldName = "ID"): string => {
  if (!isValidObjectId(id)) {
    throw new BadRequestError(`Invalid ${fieldName}.`, "INVALID_ID");
  }
  return id;
};

export const assertPositiveAmount = (value: unknown): number => {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0 || num >= 1e12) {
    throw new BadRequestError("Amount must be a valid positive number.", "INVALID_AMOUNT");
  }
  return Math.round(num * 100) / 100;
};

export const assertTransactionType = (value: unknown): "income" | "expense" => {
  if (value !== "income" && value !== "expense") {
    throw new BadRequestError('Type must be either "income" or "expense".', "INVALID_TYPE");
  }
  return value;
};

export const assertRole = (value: unknown): "user" | "admin" => {
  if (value !== "user" && value !== "admin") {
    throw new BadRequestError('Role must be either "user" or "admin".', "INVALID_ROLE");
  }
  return value;
};

export const assertPlan = (value: unknown): "free" | "premium" => {
  if (value !== "free" && value !== "premium") {
    throw new BadRequestError('Plan must be either "free" or "premium".', "INVALID_PLAN");
  }
  return value;
};

export const escapeRegex = (value: string): string => {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
};

export const escapeHtml = (unsafe: string): string => {
  return unsafe
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
};

export const sanitizeLocation = (loc: unknown): { lat?: number; lng?: number; address?: string } | undefined => {
  if (!loc || typeof loc !== "object") return undefined;
  const obj = loc as Record<string, unknown>;
  const out: { lat?: number; lng?: number; address?: string } = {};

  if (typeof obj.lat === "number" && Number.isFinite(obj.lat) && obj.lat >= -90 && obj.lat <= 90) {
    out.lat = obj.lat;
  }
  if (typeof obj.lng === "number" && Number.isFinite(obj.lng) && obj.lng >= -180 && obj.lng <= 180) {
    out.lng = obj.lng;
  }
  if (typeof obj.address === "string" && obj.address.trim()) {
    out.address = obj.address.trim().slice(0, 200);
  }

  return Object.keys(out).length > 0 ? out : undefined;
};
