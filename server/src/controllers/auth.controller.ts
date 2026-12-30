import { Request, Response } from "express";
import { AuthRequest } from "../middleware/auth.middleware";
import { asyncHandler } from "../middleware/error.middleware";
import { env } from "../config/env";
import { clearRefreshCookie, parseCookies, setRefreshCookie } from "../utils/cookies";
import * as authService from "../services/auth.service";

const isMobileClient = (req: Request): boolean => {
  return String(req.headers["x-client-type"] || "").toLowerCase() === "mobile";
};

const sendAuthResult = (
  req: Request,
  res: Response,
  statusCode: number,
  payload: Record<string, unknown>,
  refreshCookieValue: string
) => {
  setRefreshCookie(res, refreshCookieValue);
  if (isMobileClient(req)) {
    res.status(statusCode).json({ ...payload, refreshToken: refreshCookieValue });
    return;
  }
  res.status(statusCode).json(payload);
};

export const requestRegisterOtp = asyncHandler(async (req: Request, res: Response) => {
  const result = await authService.requestRegisterOtp(req.body?.email);
  res.status(200).json(result);
});

export const registerUser = asyncHandler(async (req: Request, res: Response) => {
  const result = await authService.registerUser(req.body || {}, req.headers["user-agent"], req.ip);
  sendAuthResult(req, res, 201, result.payload, result.refreshCookieValue);
});

export const requestResetOtp = asyncHandler(async (req: Request, res: Response) => {
  const result = await authService.requestResetOtp(req.body?.email);
  res.status(200).json(result);
});

export const resetPassword = asyncHandler(async (req: Request, res: Response) => {
  const result = await authService.resetPassword(req.body || {});
  res.status(200).json(result);
});

export const authUser = asyncHandler(async (req: Request, res: Response) => {
  const result = await authService.loginUser(req.body || {}, req.headers["user-agent"], req.ip);
  if ("refreshCookieValue" in result && result.refreshCookieValue) {
    sendAuthResult(req, res, 200, result.payload, result.refreshCookieValue);
    return;
  }
  res.status(200).json(result);
});

export const verifyAdminLoginOtp = asyncHandler(async (req: Request, res: Response) => {
  const result = await authService.verifyAdminLoginOtp(req.body || {}, req.headers["user-agent"], req.ip);
  sendAuthResult(req, res, 200, result.payload, result.refreshCookieValue);
});

export const refreshToken = asyncHandler(async (req: Request, res: Response) => {
  const cookies = parseCookies(req.headers.cookie);
  const rawRefresh = cookies[env.refreshCookieName] || (typeof req.body?.refreshToken === "string" ? req.body.refreshToken : undefined);
  try {
    const result = await authService.refreshSession(rawRefresh, req.ip);
    sendAuthResult(req, res, 200, result.payload, result.refreshCookieValue);
  } catch (err) {
    clearRefreshCookie(res);
    throw err;
  }
});

export const logoutUser = asyncHandler(async (req: Request, res: Response) => {
  const cookies = parseCookies(req.headers.cookie);
  const rawRefresh = cookies[env.refreshCookieName] || (typeof req.body?.refreshToken === "string" ? req.body.refreshToken : undefined);
  const result = await authService.logoutByTokenOrCookie(req.headers.authorization, rawRefresh);
  clearRefreshCookie(res);
  res.status(200).json(result);
});

export const updateUserSettings = asyncHandler(async (req: AuthRequest, res: Response) => {
  const result = await authService.updateUserSettings(req.user._id.toString(), req.body || {});
  res.status(200).json(result);
});

export const getActiveSessions = asyncHandler(async (req: AuthRequest, res: Response) => {
  const sessions = await authService.getActiveSessions(
    req.user._id.toString(),
    req.currentSessionId || req.user.currentSessionId
  );
  res.status(200).json(sessions);
});

export const deleteSession = asyncHandler(async (req: AuthRequest, res: Response) => {
  const result = await authService.deleteSession(req.user._id.toString(), String(req.params.id));
  res.status(200).json(result);
});

export const deleteAllOtherSessions = asyncHandler(async (req: AuthRequest, res: Response) => {
  const result = await authService.deleteAllOtherSessions(
    req.user._id.toString(),
    req.currentSessionId || req.user.currentSessionId
  );
  res.status(200).json(result);
});
