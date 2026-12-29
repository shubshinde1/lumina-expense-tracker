import crypto from "crypto";
import { User } from "../models/User";
import { Category } from "../models/Category";
import { Otp } from "../models/Otp";
import { generateToken } from "../utils/generateToken";
import { sendOtpEmail } from "../utils/mailer";
import { parseUserAgent } from "../utils/userAgent";
import { env } from "../config/env";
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
  const { deviceType, browserName, os } = parseUserAgent(userAgent);
  user.sessions.push({
    _id: sessionId,
    deviceType,
    browserName,
    os,
    ip: ip || "Unknown IP",
    createdAt: new Date(),
    lastUsed: new Date(),
  });
  await user.save();
  return sessionId;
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
    payload.token = generateToken(user._id.toString(), sessionId, user.tokenVersion || 0);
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

  const sessionId = await createSessionForUser(user, userAgent, ip);
  return formatAuthResponse(user, sessionId);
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

  const sessionId = await createSessionForUser(user, userAgent, ip);
  return formatAuthResponse(user, sessionId);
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

  const sessionId = await createSessionForUser(user, userAgent, ip);
  return formatAuthResponse(user, sessionId);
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
