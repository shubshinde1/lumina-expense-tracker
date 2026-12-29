import { Response } from "express";
import { AuthRequest } from "../middleware/auth.middleware";
import { asyncHandler } from "../middleware/error.middleware";
import * as adminService from "../services/admin.service";

export const getUsers = asyncHandler(async (_req: AuthRequest, res: Response) => {
  res.status(200).json(await adminService.getUsers());
});

export const updateUserRole = asyncHandler(async (req: AuthRequest, res: Response) => {
  res.status(200).json(await adminService.updateUserRole(String(req.params.id), req.body?.role));
});

export const deleteUser = asyncHandler(async (req: AuthRequest, res: Response) => {
  res.status(200).json(await adminService.deleteUser(String(req.params.id)));
});

export const getGlobalCategories = asyncHandler(async (_req: AuthRequest, res: Response) => {
  res.status(200).json(await adminService.getGlobalCategories());
});

export const createGlobalCategory = asyncHandler(async (req: AuthRequest, res: Response) => {
  res.status(201).json(await adminService.createGlobalCategory(req.body || {}));
});

export const deleteGlobalCategory = asyncHandler(async (req: AuthRequest, res: Response) => {
  res.status(200).json(await adminService.deleteGlobalCategory(String(req.params.id)));
});

export const getPlatformStats = asyncHandler(async (_req: AuthRequest, res: Response) => {
  res.status(200).json(await adminService.getPlatformStats());
});

export const getAllTransactions = asyncHandler(async (req: AuthRequest, res: Response) => {
  res.status(200).json(await adminService.getAllTransactions(req.query as Record<string, any>));
});

export const getUserAnalytics = asyncHandler(async (req: AuthRequest, res: Response) => {
  res.status(200).json(await adminService.getUserAnalytics(String(req.params.id), req.query.tz));
});

export const toggleUserSuspension = asyncHandler(async (req: AuthRequest, res: Response) => {
  res.status(200).json(await adminService.toggleUserSuspension(String(req.params.id)));
});

export const updateUserPlan = asyncHandler(async (req: AuthRequest, res: Response) => {
  res.status(200).json(await adminService.updateUserPlan(String(req.params.id), req.body?.plan));
});

export const resetUserPassword = asyncHandler(async (req: AuthRequest, res: Response) => {
  res.status(200).json(await adminService.resetUserPassword(String(req.params.id), req.body?.newPassword));
});

export const sendBroadcast = asyncHandler(async (req: AuthRequest, res: Response) => {
  res.status(200).json(await adminService.sendBroadcast(req.body || {}));
});
