import express from "express";
import {
  registerUser,
  authUser,
  refreshToken,
  logoutUser,
  verifyAdminLoginOtp,
  requestRegisterOtp,
  requestResetOtp,
  resetPassword,
  updateUserSettings,
  getActiveSessions,
  deleteSession,
  deleteAllOtherSessions,
} from "../controllers/auth.controller";
import { protect } from "../middleware/auth.middleware";
import { checkIdempotency } from "../middleware/idempotency.middleware";
import { createRateLimiter } from "../middleware/security.middleware";

const router = express.Router();

const authLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 30,
  keyPrefix: "auth",
  message: "Too many authentication attempts. Please try again later.",
});

const otpRequestLimiter = createRateLimiter({
  windowMs: 10 * 60 * 1000,
  max: 6,
  keyPrefix: "otp_req",
  message: "Too many OTP requests. Please wait before trying again.",
});

const otpVerifyLimiter = createRateLimiter({
  windowMs: 10 * 60 * 1000,
  max: 12,
  keyPrefix: "otp_verify",
  message: "Too many OTP verification attempts. Please try again later.",
});

const refreshLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 120,
  keyPrefix: "auth_refresh",
  message: "Too many token refresh attempts. Please try again later.",
});

// Registration Flow
router.post("/register/otp", otpRequestLimiter, requestRegisterOtp);
router.post("/register", otpVerifyLimiter, registerUser);

// Password Reset Flow
router.post("/reset/otp", otpRequestLimiter, requestResetOtp);
router.post("/reset", otpVerifyLimiter, resetPassword);

// Login / Refresh / Logout Flow
router.post("/login", authLimiter, authUser);
router.post("/login/verify", otpVerifyLimiter, verifyAdminLoginOtp);
router.post("/refresh", refreshLimiter, refreshToken);
router.post("/logout", logoutUser);

// User settings route
router.put("/settings", protect, checkIdempotency, updateUserSettings);

// Session Management routes
router.get("/sessions", protect, getActiveSessions);
router.delete("/sessions/:id", protect, deleteSession);
router.delete("/sessions", protect, deleteAllOtherSessions);

export default router;
