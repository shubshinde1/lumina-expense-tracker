import crypto from "crypto";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import { User } from "../models/User";
import { Category } from "../models/Category";
import { Otp } from "../models/Otp";
import {
  formatRefreshCookieValue,
  generateAccessToken,
  generateRefreshSecret,
  hashRefreshToken,
  parseRefreshCookieValue,
} from "../utils/generateToken";
import { sendOtpEmail } from "../utils/mailer";
import { parseUserAgent } from "../utils/userAgent";
import { env } from "../config/env";
import { logger } from "../utils/logger";
import {
  BadRequestError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
} from "../utils/errors";
import {
  assertNonEmptyString,
  assertValidEmail,
  assertValidOtp,
  assertValidPassword,
} from "../utils/validators";
import { resolveTimezone } from "../utils/dateUtils";

const generateOtpCode = () => crypto.randomInt(100000, 1000000).toString();

const makeRoomForSession = (user: any) => {
  while (user.sessions && user.sessions.length >= env.maxActiveSessions) {
    let oldestIndex = 0;
    user.sessions.forEach((session: any, index: number) => {
      const oldestTime = new Date(user.sessions[oldestIndex]?.createdAt || 0).getTime();
      const currentTime = new Date(session?.createdAt || 0).getTime();
      if (currentTime < oldestTime) oldestIndex = index;
    });
    user.sessions.splice(oldestIndex, 1);
  }
};

const createSessionForUser = async (user: any, userAgent: string | undefined, ip: string | undefined) => {
  makeRoomForSession(user);
  const sessionId = `sess_${crypto.randomUUID()}`;
  const rawSecret = generateRefreshSecret();
  const refreshTokenHash = hashRefreshToken(rawSecret);
  const refreshExpiresAt = new Date(Date.now() + env.refreshTokenTtlMs);
  const { deviceType, browserName, os } = parseUserAgent(userAgent);
  user.sessions.push({
    _id: sessionId,
    deviceType,
    browserName,
    os,
    ip: ip || "Unknown IP",
    refreshTokenHash,
    refreshExpiresAt,
    createdAt: new Date(),
    lastUsed: new Date(),
  });
  await user.save();
  const refreshCookieValue = formatRefreshCookieValue(user._id.toString(), sessionId, rawSecret);
  return { sessionId, refreshCookieValue };
};

const safeHashEqual = (a?: string | null, b?: string | null): boolean => {
  if (!a || !b) return false;
  const bufA = Buffer.from(a, "hex");
  const bufB = Buffer.from(b, "hex");
  if (bufA.length === 0 || bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
};

const formatAuthResponse = (user: any, sessionId?: string) => {
  const payload: Record<string, unknown> = {
    _id: user._id,
    name: user.name,
    email: user.email,
    plan: user.plan,
    role: user.role,
    timezone: user.timezone || env.defaultTimezone,
    settings: user.settings || { autoOpenKeyboard: true, smsParserActive: true },
  };
  if (sessionId) {
    const accessToken = generateAccessToken(user._id.toString(), sessionId, user.tokenVersion || 0);
    payload.token = accessToken;
    payload.accessToken = accessToken;
  }
  return payload;
};

const verifyAndConsumeOtp = async (
  email: string,
  otp: string,
  type: "register" | "reset" | "login"
): Promise<void> => {
  const record = await Otp.findOne({ email, type });
  if (!record) {
    throw new BadRequestError("Invalid or expired OTP. Please request a new one.", "INVALID_OTP");
  }

  if ((record.attempts || 0) >= env.otpMaxAttempts) {
    await Otp.deleteMany({ email, type });
    throw new BadRequestError("Maximum OTP attempts exceeded. Please request a new code.", "OTP_LOCKED");
  }

  const matches =
    record.otp.length === otp.length &&
    crypto.timingSafeEqual(Buffer.from(record.otp), Buffer.from(otp));

  if (!matches) {
    record.attempts = (record.attempts || 0) + 1;
    await record.save();
    throw new BadRequestError("Invalid or expired OTP. Please try again.", "INVALID_OTP");
  }

  await Otp.deleteMany({ email, type });
};

export const requestRegisterOtp = async (rawEmail: unknown) => {
  const email = assertValidEmail(rawEmail);
  const existing = await User.findOne({ email });
  if (existing) {
    throw new BadRequestError("User already exists with this email.", "EMAIL_EXISTS");
  }

  await Otp.deleteMany({ email, type: "register" });
  const code = generateOtpCode();
  await Otp.create({ email, otp: code, type: "register", attempts: 0 });
  await sendOtpEmail(email, code, "register");
  return { message: "OTP sent successfully to email" };
};

export const registerUser = async (
  body: { name?: unknown; email?: unknown; password?: unknown; otp?: unknown },
  userAgent?: string,
  ip?: string
) => {
  const name = assertNonEmptyString(body.name, "Name", 100);
  const email = assertValidEmail(body.email);
  const password = assertValidPassword(body.password);
  const otp = assertValidOtp(body.otp);

  const existing = await User.findOne({ email });
  if (existing) {
    throw new BadRequestError("User already exists with this email.", "EMAIL_EXISTS");
  }

  await verifyAndConsumeOtp(email, otp, "register");

  const user = await User.create({
    name,
    email,
    password,
    timezone: env.defaultTimezone,
  });

  const defaultCategories = [
    {
      name: "Vehicle",
      type: "expense",
      icon: "directions_car",
      color: "#f87171",
      user: user._id,
      subcategories: [
        { name: "Fuel", user: user._id },
        { name: "Service", user: user._id },
      ],
    },
    {
      name: "Food",
      type: "expense",
      icon: "restaurant",
      color: "#fb923c",
      user: user._id,
      subcategories: [
        { name: "Groceries", user: user._id },
        { name: "Dining Out", user: user._id },
      ],
    },
    {
      name: "Bills",
      type: "expense",
      icon: "receipt_long",
      color: "#60a5fa",
      user: user._id,
      subcategories: [
        { name: "Internet", user: user._id },
        { name: "Electricity", user: user._id },
      ],
    },
    {
      name: "Travel",
      type: "expense",
      icon: "flight_takeoff",
      color: "#c084fc",
      user: user._id,
      subcategories: [
        { name: "Flights", user: user._id },
        { name: "Hotels", user: user._id },
      ],
    },
    {
      name: "Salary",
      type: "income",
      icon: "payments",
      color: "#6bfe9c",
      user: user._id,
      subcategories: [{ name: "Main Job", user: user._id }],
    },
  ];
  await Category.insertMany(defaultCategories);

  const { sessionId, refreshCookieValue } = await createSessionForUser(user, userAgent, ip);
  return { payload: formatAuthResponse(user, sessionId), refreshCookieValue };
};

export const requestResetOtp = async (rawEmail: unknown) => {
  const email = assertValidEmail(rawEmail);
  const user = await User.findOne({ email });
  if (!user) {
    throw new NotFoundError("No account found with that email.", "USER_NOT_FOUND");
  }

  await Otp.deleteMany({ email, type: "reset" });
  const code = generateOtpCode();
  await Otp.create({ email, otp: code, type: "reset", attempts: 0 });
  await sendOtpEmail(email, code, "reset");
  return { message: "Password reset OTP sent to email" };
};

export const resetPassword = async (body: {
  email?: unknown;
  otp?: unknown;
  newPassword?: unknown;
  logoutOthers?: unknown;
}) => {
  const email = assertValidEmail(body.email);
  const otp = assertValidOtp(body.otp);
  const newPassword = assertValidPassword(body.newPassword, "New password");

  const user = await User.findOne({ email });
  if (!user) {
    throw new NotFoundError("No user found.", "USER_NOT_FOUND");
  }

  await verifyAndConsumeOtp(email, otp, "reset");

  user.password = newPassword;
  if (body.logoutOthers === true) {
    user.tokenVersion = (user.tokenVersion || 0) + 1;
    user.sessions = [] as any;
  }
  await user.save();

  return { message: "Password updated successfully!" };
};

export const loginUser = async (
  body: { email?: unknown; password?: unknown },
  userAgent?: string,
  ip?: string
) => {
  const email = assertValidEmail(body.email);
  if (typeof body.password !== "string" || !body.password) {
    throw new BadRequestError("Password is required.");
  }

  const user = await User.findOne({ email });
  if (!user || !(await (user as any).matchPassword(body.password))) {
    throw new UnauthorizedError("Invalid email or password", "INVALID_CREDENTIALS");
  }

  if (user.isSuspended) {
    throw new ForbiddenError("Your account has been suspended. Please contact support.", "ACCOUNT_SUSPENDED");
  }

  if (user.role === "admin") {
    await Otp.deleteMany({ email: user.email, type: "login" });
    const code = generateOtpCode();
    await Otp.create({ email: user.email, otp: code, type: "login", attempts: 0 });
    await sendOtpEmail(user.email, code, "login");
    return {
      requiresOtp: true,
      email: user.email,
      message: "A login verification code has been sent to your email.",
    };
  }

  const { sessionId, refreshCookieValue } = await createSessionForUser(user, userAgent, ip);
  return { payload: formatAuthResponse(user, sessionId), refreshCookieValue };
};

export const verifyAdminLoginOtp = async (
  body: { email?: unknown; otp?: unknown },
  userAgent?: string,
  ip?: string
) => {
  const email = assertValidEmail(body.email);
  const otp = assertValidOtp(body.otp);

  const user = await User.findOne({ email });
  if (!user) {
    throw new NotFoundError("Admin user not found", "USER_NOT_FOUND");
  }

  if (user.role !== "admin") {
    throw new ForbiddenError("Unauthorized: Admin access required.", "ADMIN_REQUIRED");
  }

  if (user.isSuspended) {
    throw new ForbiddenError("Your account has been suspended. Please contact support.", "ACCOUNT_SUSPENDED");
  }

  await verifyAndConsumeOtp(email, otp, "login");

  const { sessionId, refreshCookieValue } = await createSessionForUser(user, userAgent, ip);
  return { payload: formatAuthResponse(user, sessionId), refreshCookieValue };
};

export const refreshSession = async (rawRefreshValue: string | undefined, ip?: string) => {
  const parsed = parseRefreshCookieValue(rawRefreshValue);
  if (!parsed || !mongoose.Types.ObjectId.isValid(parsed.userId)) {
    throw new UnauthorizedError("Invalid refresh token", "REFRESH_INVALID");
  }

  const { userId, sessionId, rawSecret } = parsed;
  const incomingHash = hashRefreshToken(rawSecret);
  const nextRawSecret = generateRefreshSecret();
  const nextHash = hashRefreshToken(nextRawSecret);
  const now = new Date();
  const nextExpiresAt = new Date(now.getTime() + env.refreshTokenTtlMs);

  const updatedUser = await User.findOneAndUpdate(
    {
      _id: userId,
      isSuspended: { $ne: true },
      sessions: {
        $elemMatch: {
          _id: sessionId,
          refreshTokenHash: incomingHash,
          refreshExpiresAt: { $gt: now },
        },
      },
    },
    {
      $set: {
        "sessions.$.refreshTokenHash": nextHash,
        "sessions.$.refreshExpiresAt": nextExpiresAt,
        "sessions.$.lastUsed": now,
        "sessions.$.ip": ip || "Unknown IP",
      },
    },
    { new: true }
  ).select("-password");

  if (!updatedUser) {
    const user = await User.findById(userId).select("-password");
    if (!user) {
      throw new UnauthorizedError("Invalid refresh token", "REFRESH_INVALID");
    }
    if (user.isSuspended) {
      throw new ForbiddenError("Your account is suspended. Access denied.", "ACCOUNT_SUSPENDED");
    }

    const session = user.sessions?.find((s: any) => s._id === sessionId);
    if (!session) {
      throw new UnauthorizedError("Session expired or terminated. Please log in again.", "SESSION_REVOKED");
    }
    if (!session.refreshTokenHash) {
      throw new UnauthorizedError("Refresh token not enabled for this session", "REFRESH_INVALID");
    }

    if (!safeHashEqual(session.refreshTokenHash, incomingHash)) {
      // Refresh token reuse detected — revoke this session immediately
      await User.updateOne({ _id: userId }, { $pull: { sessions: { _id: sessionId } } });
      logger.warn("refresh_token_reuse_detected", { userId, sessionId, ip });
      throw new UnauthorizedError(
        "Session invalidated due to suspicious token reuse. Please log in again.",
        "REFRESH_REUSED"
      );
    }

    const expMs = session.refreshExpiresAt ? new Date(session.refreshExpiresAt).getTime() : 0;
    if (expMs <= now.getTime()) {
      await User.updateOne({ _id: userId }, { $pull: { sessions: { _id: sessionId } } });
      throw new UnauthorizedError("Refresh token expired. Please log in again.", "REFRESH_EXPIRED");
    }

    throw new UnauthorizedError("Invalid refresh token", "REFRESH_INVALID");
  }

  const nextCookieValue = formatRefreshCookieValue(updatedUser._id.toString(), sessionId, nextRawSecret);
  return {
    payload: formatAuthResponse(updatedUser, sessionId),
    refreshCookieValue: nextCookieValue,
  };
};

export const logoutByTokenOrCookie = async (authHeader?: string, rawRefreshValue?: string) => {
  // 1. Try Bearer access token first if present and valid
  if (authHeader && authHeader.startsWith("Bearer ")) {
    try {
      const token = authHeader.split(" ")[1];
      const decoded = jwt.verify(token, env.jwtSecret) as { id?: string; sessionId?: string };
      if (decoded.id && decoded.sessionId && mongoose.Types.ObjectId.isValid(decoded.id)) {
        await User.updateOne({ _id: decoded.id }, { $pull: { sessions: { _id: decoded.sessionId } } });
        return { message: "Logged out successfully" };
      }
    } catch {
      // Access token may be expired — fall through to refresh cookie
    }
  }

  // 2. Fall back to verified refresh cookie
  const parsed = parseRefreshCookieValue(rawRefreshValue);
  if (parsed && mongoose.Types.ObjectId.isValid(parsed.userId)) {
    const incomingHash = hashRefreshToken(parsed.rawSecret);
    const user = await User.findById(parsed.userId).select("sessions");
    const session = user?.sessions?.find((s: any) => s._id === parsed.sessionId);
    if (session && safeHashEqual(session.refreshTokenHash, incomingHash)) {
      await User.updateOne(
        { _id: parsed.userId },
        { $pull: { sessions: { _id: parsed.sessionId } } }
      );
    }
  }

  return { message: "Logged out successfully" };
};

export const logoutCurrentSession = async (userId: string, currentSessionId?: string) => {
  if (!currentSessionId) return { message: "Logged out" };
  await User.updateOne({ _id: userId }, { $pull: { sessions: { _id: currentSessionId } } });
  return { message: "Logged out successfully" };
};

export const updateUserSettings = async (
  userId: string,
  body: { autoOpenKeyboard?: unknown; smsParserActive?: unknown; timezone?: unknown }
) => {
  const user = await User.findById(userId);
  if (!user) {
    throw new NotFoundError("User not found");
  }

  if (!(user as any).settings) {
    (user as any).settings = { autoOpenKeyboard: true, smsParserActive: true };
  }
  if (typeof body.autoOpenKeyboard === "boolean") {
    (user as any).settings.autoOpenKeyboard = body.autoOpenKeyboard;
  }
  if (typeof body.smsParserActive === "boolean") {
    (user as any).settings.smsParserActive = body.smsParserActive;
  }
  if (typeof body.timezone === "string" && body.timezone.trim()) {
    user.timezone = resolveTimezone(body.timezone);
  }

  user.markModified("settings");
  await user.save();
  return formatAuthResponse(user);
};

export const getActiveSessions = async (userId: string, currentSessionId?: string) => {
  const user = await User.findById(userId).select("sessions");
  if (!user) {
    throw new NotFoundError("User not found");
  }

  return user.sessions.map((s: any) => ({
    _id: s._id,
    deviceType: s.deviceType,
    browserName: s.browserName,
    os: s.os,
    ip: s.ip,
    createdAt: s.createdAt,
    lastUsed: s.lastUsed,
    isCurrent: s._id === currentSessionId,
  }));
};

export const deleteSession = async (userId: string, sessionId: string) => {
  const user = await User.findById(userId);
  if (!user) {
    throw new NotFoundError("User not found");
  }
  user.sessions = user.sessions.filter((s: any) => s._id !== sessionId) as any;
  await user.save();
  return { message: "Device session removed successfully" };
};

export const deleteAllOtherSessions = async (userId: string, currentSessionId?: string) => {
  const user = await User.findById(userId);
  if (!user) {
    throw new NotFoundError("User not found");
  }
  user.sessions = user.sessions.filter((s: any) => s._id === currentSessionId) as any;
  await user.save();
  return { message: "All other device sessions terminated" };
};
