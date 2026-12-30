import express from "express";
import { protect } from "../middleware/auth.middleware";
import { createRateLimiter } from "../middleware/security.middleware";
import {
  getNotifications,
  getUnreadCount,
  createStreamTicket,
  streamNotifications,
  markAsRead,
  markAllAsRead,
  deleteNotification,
} from "../controllers/notification.controller";

const router = express.Router();

const streamTicketLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 30,
  keyPrefix: "notif_stream_ticket",
});

router.get("/", protect, getNotifications);
router.get("/unread-count", protect, getUnreadCount);
router.post("/stream-ticket", protect, streamTicketLimiter, createStreamTicket);
// Authenticated via short-lived single-use stream ticket (no JWT in query string)
router.get("/stream", streamNotifications);
router.put("/read-all", protect, markAllAsRead);
router.put("/:id/read", protect, markAsRead);
router.delete("/:id", protect, deleteNotification);

export default router;
