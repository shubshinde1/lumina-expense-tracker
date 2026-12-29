import { Response } from "express";
import { AuthRequest } from "../middleware/auth.middleware";
import { asyncHandler } from "../middleware/error.middleware";
import * as notificationService from "../services/notification.service";

export const getNotifications = asyncHandler(async (req: AuthRequest, res: Response) => {
  const list = await notificationService.getNotifications(req.user._id.toString());
  res.status(200).json(list);
});

export const markAsRead = asyncHandler(async (req: AuthRequest, res: Response) => {
  const notif = await notificationService.markAsRead(req.user._id.toString(), String(req.params.id));
  res.status(200).json(notif);
});

export const markAllAsRead = asyncHandler(async (req: AuthRequest, res: Response) => {
  const result = await notificationService.markAllAsRead(req.user._id.toString());
  res.status(200).json(result);
});

export const deleteNotification = asyncHandler(async (req: AuthRequest, res: Response) => {
  const result = await notificationService.deleteNotification(req.user._id.toString(), String(req.params.id));
  res.status(200).json(result);
});
