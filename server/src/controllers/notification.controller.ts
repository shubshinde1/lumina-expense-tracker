import { Request, Response } from "express";
import { AuthRequest } from "../middleware/auth.middleware";
import { asyncHandler } from "../middleware/error.middleware";
import * as notificationService from "../services/notification.service";
import {
  consumeStreamTicket,
  issueStreamTicket,
  registerNotificationStream,
} from "../services/notificationHub";
import { UnauthorizedError } from "../utils/errors";

export const getNotifications = asyncHandler(async (req: AuthRequest, res: Response) => {
  const list = await notificationService.getNotifications(req.user._id.toString());
  res.status(200).json(list);
});

export const getUnreadCount = asyncHandler(async (req: AuthRequest, res: Response) => {
  const result = await notificationService.getUnreadCount(req.user._id.toString());
  res.status(200).json(result);
});

export const createStreamTicket = asyncHandler(async (req: AuthRequest, res: Response) => {
  const ticket = issueStreamTicket(req.user._id.toString());
  res.status(200).json({ ticket });
});

export const streamNotifications = (req: Request, res: Response) => {
  const ticket = typeof req.query.ticket === "string" ? req.query.ticket.trim() : "";
  if (!ticket) {
    throw new UnauthorizedError("Stream ticket is required.", "MISSING_STREAM_TICKET");
  }

  const userId = consumeStreamTicket(ticket);
  if (!userId) {
    throw new UnauthorizedError("Invalid or expired stream ticket.", "INVALID_STREAM_TICKET");
  }

  res.status(200);
  res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no"); // Disable proxy buffering (Nginx/Render)
  res.flushHeaders?.();

  res.write("retry: 5000\n: connected\n\n");
  registerNotificationStream(userId, res);
};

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
