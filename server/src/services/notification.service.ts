import { Notification } from "../models/Notification";
import { NotFoundError } from "../utils/errors";
import { assertObjectId } from "../utils/validators";

export const getNotifications = async (userId: string) => {
  return Notification.find({ user: userId }).sort({ createdAt: -1 }).limit(50);
};

export const getUnreadCount = async (userId: string) => {
  const unreadCount = await Notification.countDocuments({ user: userId, isRead: false });
  return { unreadCount };
};

export const markAsRead = async (userId: string, rawId: string) => {
  const id = assertObjectId(rawId, "notification ID");
  const notification = await Notification.findOneAndUpdate(
    { _id: id, user: userId },
    { $set: { isRead: true } },
    { new: true }
  );
  if (!notification) {
    throw new NotFoundError("Notification not found");
  }
  return notification;
};

export const markAllAsRead = async (userId: string) => {
  await Notification.updateMany({ user: userId, isRead: false }, { $set: { isRead: true } });
  return { message: "All notifications marked as read" };
};

export const deleteNotification = async (userId: string, rawId: string) => {
  const id = assertObjectId(rawId, "notification ID");
  const notification = await Notification.findOneAndDelete({ _id: id, user: userId });
  if (!notification) {
    throw new NotFoundError("Notification not found");
  }
  return { message: "Notification removed" };
};
