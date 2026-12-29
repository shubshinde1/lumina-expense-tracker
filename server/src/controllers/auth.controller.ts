import { Request, Response } from "express";
import { AuthRequest } from "../middleware/auth.middleware";
import { asyncHandler } from "../middleware/error.middleware";
import * as authService from "../services/auth.service";

export const requestRegisterOtp = asyncHandler(async (req: Request, res: Response) => {
  const result = await authService.requestRegisterOtp(req.body?.email);
  res.status(200).json(result);
});

export const registerUser = asyncHandler(async (req: Request, res: Response) => {
  const result = await authService.registerUser(req.body || {}, req.headers["user-agent"], req.ip);
  res.status(201).json(result);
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
  res.status(200).json(result);
});

export const verifyAdminLoginOtp = asyncHandler(async (req: Request, res: Response) => {
  const result = await authService.verifyAdminLoginOtp(req.body || {}, req.headers["user-agent"], req.ip);
  res.status(200).json(result);
});

export const logoutUser = asyncHandler(async (req: AuthRequest, res: Response) => {
  const result = await authService.logoutCurrentSession(
    req.user._id.toString(),
    req.currentSessionId || req.user.currentSessionId
  );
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
