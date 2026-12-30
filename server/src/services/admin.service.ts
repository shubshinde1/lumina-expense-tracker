import mongoose from "mongoose";
import { User } from "../models/User";
import { Category } from "../models/Category";
import { Transaction } from "../models/Transaction";
import { PaymentMode } from "../models/PaymentMode";
import { Notification } from "../models/Notification";
import { ProcessedMutation } from "../models/ProcessedMutation";
import { Otp } from "../models/Otp";
import { sendBroadcastEmail } from "../utils/mailer";
import { publishNotification } from "./notificationHub";
import { buildDateRangeFilter, resolveTimezone } from "../utils/dateUtils";
import { BadRequestError, NotFoundError } from "../utils/errors";
import {
  assertNonEmptyString,
  assertObjectId,
  assertPlan,
  assertRole,
  assertTransactionType,
  assertValidPassword,
  isValidObjectId,
} from "../utils/validators";

export const getUsers = async () => {
  return User.aggregate([
    {
      $lookup: {
        from: "transactions",
        let: { userId: "$_id" },
        pipeline: [
          {
            $match: {
              $expr: { $eq: ["$user", "$$userId"] },
              deleted: { $ne: true },
            },
          },
          { $count: "count" },
        ],
        as: "txStats",
      },
    },
    {
      $project: {
        name: 1,
        email: 1,
        role: 1,
        plan: 1,
        isSuspended: 1,
        createdAt: 1,
        transactionCount: { $ifNull: [{ $arrayElemAt: ["$txStats.count", 0] }, 0] },
      },
    },
    { $sort: { createdAt: -1 } },
  ]);
};

export const updateUserRole = async (rawId: string, rawRole: unknown) => {
  const id = assertObjectId(rawId, "user ID");
  const role = assertRole(rawRole);

  const user = await User.findById(id);
  if (!user) {
    throw new NotFoundError("User not found");
  }
  user.role = role;
  await user.save();

  return { _id: user._id, name: user.name, email: user.email, role: user.role };
};

export const deleteUser = async (rawId: string) => {
  const id = assertObjectId(rawId, "user ID");
  const user = await User.findById(id);
  if (!user) {
    throw new NotFoundError("User not found");
  }

  await Promise.all([
    Transaction.deleteMany({ user: id }),
    Category.deleteMany({ user: id }),
    PaymentMode.deleteMany({ user: id }),
    Notification.deleteMany({ user: id }),
    ProcessedMutation.deleteMany({ userId: id }),
    Otp.deleteMany({ email: user.email }),
  ]);
  await user.deleteOne();

  return { message: "User and all associated data removed" };
};

export const getGlobalCategories = async () => {
  return Category.find({ isGlobal: true, deleted: { $ne: true } });
};

export const createGlobalCategory = async (body: {
  name?: unknown;
  icon?: unknown;
  color?: unknown;
  type?: unknown;
}) => {
  const name = assertNonEmptyString(body.name, "Category name", 60);
  const type = assertTransactionType(body.type);
  const icon = typeof body.icon === "string" && body.icon.trim() ? body.icon.trim().slice(0, 60) : "wallet";
  const color =
    typeof body.color === "string" && /^#[0-9a-fA-F]{3,8}$/.test(body.color.trim())
      ? body.color.trim()
      : "#6bfe9c";

  return Category.create({ name, icon, color, type, isGlobal: true });
};

export const deleteGlobalCategory = async (rawId: string) => {
  const id = assertObjectId(rawId, "category ID");
  const category = await Category.findOneAndUpdate(
    { _id: id, isGlobal: true, deleted: { $ne: true } },
    { $set: { deleted: true } },
    { new: true }
  );
  if (!category) {
    throw new NotFoundError("Global category not found");
  }
  return { message: "Global category removed" };
};

export const getPlatformStats = async () => {
  const activeTxFilter = { deleted: { $ne: true } };

  const [
    totalUsers,
    activeUsers,
    suspendedUsers,
    freeUsers,
    premiumUsers,
    totalTransactions,
    volumeStats,
    recentActivity,
  ] = await Promise.all([
    User.countDocuments(),
    User.countDocuments({ isSuspended: false }),
    User.countDocuments({ isSuspended: true }),
    User.countDocuments({ plan: "free" }),
    User.countDocuments({ plan: "premium" }),
    Transaction.countDocuments(activeTxFilter),
    Transaction.aggregate([
      { $match: activeTxFilter },
      { $group: { _id: "$type", total: { $sum: "$amount" } } },
    ]),
    Transaction.find(activeTxFilter)
      .sort({ createdAt: -1 })
      .limit(5)
      .populate("user", "name email")
      .populate("category", "name icon color"),
  ]);

  let totalIncome = 0;
  let totalExpense = 0;
  volumeStats.forEach((stat) => {
    if (stat._id === "income") totalIncome = stat.total;
    if (stat._id === "expense") totalExpense = stat.total;
  });

  return {
    totalUsers,
    activeUsers,
    suspendedUsers,
    freeUsers,
    premiumUsers,
    totalTransactions,
    totalIncome,
    totalExpense,
    recentActivity,
  };
};

export const getAllTransactions = async (queryParams: Record<string, any>) => {
  const { userId, type, startDate, endDate, sortBy = "date", sortOrder = "desc", tz } = queryParams;
  const exportAll = queryParams.limit === "all";
  const page = Math.max(1, parseInt(String(queryParams.page), 10) || 1);
  const limit = exportAll ? 5000 : Math.min(200, Math.max(1, parseInt(String(queryParams.limit), 10) || 10));
  const skip = exportAll ? 0 : (page - 1) * limit;

  const query: Record<string, any> = { deleted: { $ne: true } };

  if (userId) {
    query.user = assertObjectId(userId, "user ID");
  }
  if (type === "income" || type === "expense") {
    query.type = type;
  }

  const dateFilter = buildDateRangeFilter(startDate, endDate, tz);
  if (dateFilter) {
    query.date = dateFilter;
  }

  const order = sortOrder === "asc" ? 1 : -1;
  const sort: Record<string, 1 | -1> = sortBy === "amount" ? { amount: order } : { date: order };

  const [total, transactions] = await Promise.all([
    Transaction.countDocuments(query),
    Transaction.find(query)
      .sort(sort)
      .skip(skip)
      .limit(limit)
      .populate("user", "name email")
      .populate("category", "name icon color"),
  ]);

  return {
    transactions,
    total,
    page: exportAll ? 1 : page,
    pages: exportAll ? 1 : Math.ceil(total / limit),
  };
};

export const getUserAnalytics = async (rawId: string, tz?: unknown) => {
  const id = assertObjectId(rawId, "user ID");
  const userId = new mongoose.Types.ObjectId(id);
  const timezone = resolveTimezone(tz);
  const activeTxFilter = { user: userId, deleted: { $ne: true } };

  const [user, monthlyTrends, categoryDistribution, recentHistory] = await Promise.all([
    User.findById(userId).select("name email role isSuspended plan timezone createdAt"),
    Transaction.aggregate([
      { $match: activeTxFilter },
      {
        $group: {
          _id: {
            year: { $year: { date: "$date", timezone } },
            month: { $month: { date: "$date", timezone } },
            type: "$type",
          },
          total: { $sum: "$amount" },
        },
      },
      { $sort: { "_id.year": -1, "_id.month": -1 } },
      { $limit: 24 },
      { $sort: { "_id.year": 1, "_id.month": 1 } },
    ]),
    Transaction.aggregate([
      { $match: { ...activeTxFilter, type: "expense" } },
      { $group: { _id: "$category", total: { $sum: "$amount" } } },
      {
        $lookup: {
          from: "categories",
          localField: "_id",
          foreignField: "_id",
          as: "category",
        },
      },
      { $unwind: "$category" },
      {
        $project: {
          name: "$category.name",
          color: "$category.color",
          total: 1,
        },
      },
      { $sort: { total: -1 } },
    ]),
    Transaction.find(activeTxFilter)
      .sort({ date: -1 })
      .limit(50)
      .populate("category", "name icon color"),
  ]);

  if (!user) {
    throw new NotFoundError("User not found");
  }

  return {
    user,
    timezone,
    monthlyTrends,
    categoryDistribution,
    history: recentHistory,
  };
};

export const toggleUserSuspension = async (rawId: string) => {
  const id = assertObjectId(rawId, "user ID");
  const user = await User.findById(id);
  if (!user) {
    throw new NotFoundError("User not found");
  }

  user.isSuspended = !user.isSuspended;
  if (user.isSuspended) {
    user.tokenVersion = (user.tokenVersion || 0) + 1;
    user.sessions = [] as any;
  }
  await user.save();

  return {
    _id: user._id,
    name: user.name,
    isSuspended: user.isSuspended,
    message: `User ${user.isSuspended ? "suspended" : "activated"} successfully`,
  };
};

export const updateUserPlan = async (rawId: string, rawPlan: unknown) => {
  const id = assertObjectId(rawId, "user ID");
  const plan = assertPlan(rawPlan);

  const user = await User.findById(id);
  if (!user) {
    throw new NotFoundError("User not found");
  }
  user.plan = plan;
  await user.save();

  return {
    _id: user._id,
    name: user.name,
    plan: user.plan,
    message: `User plan updated to ${plan}`,
  };
};

export const resetUserPassword = async (rawId: string, rawNewPassword: unknown) => {
  const id = assertObjectId(rawId, "user ID");
  const newPassword = assertValidPassword(rawNewPassword, "New password");

  const user = await User.findById(id);
  if (!user) {
    throw new NotFoundError("User not found");
  }

  user.password = newPassword;
  user.tokenVersion = (user.tokenVersion || 0) + 1;
  user.sessions = [] as any;
  await user.save();

  return { message: "User password reset successfully" };
};

export const sendBroadcast = async (body: {
  subject?: unknown;
  message?: unknown;
  target?: unknown;
  channels?: unknown;
}) => {
  const subject = assertNonEmptyString(body.subject, "Subject", 160);
  const message = assertNonEmptyString(body.message, "Message", 5000);
  const channels =
    body.channels === "email" || body.channels === "in_app" || body.channels === "both"
      ? body.channels
      : "both";

  const filter: Record<string, any> = { isSuspended: false };
  const target = body.target;

  if (target === "premium") {
    filter.plan = "premium";
  } else if (target && target !== "all") {
    const rawIds = Array.isArray(target)
      ? target
      : typeof target === "string"
        ? target.split(",").map((s) => s.trim())
        : [];
    const validIds = rawIds.filter((id) => isValidObjectId(id));
    if (validIds.length === 0) {
      throw new BadRequestError("No valid recipient IDs provided.");
    }
    filter._id = { $in: validIds };
  }

  const users = await User.find(filter).select("email");
  const emails = users.map((u) => u.email);
  if (emails.length === 0) {
    throw new NotFoundError("No recipients found for the selected target");
  }

  if (channels === "both" || channels === "email") {
    await sendBroadcastEmail(emails, subject, message);
  }

  if (channels === "both" || channels === "in_app") {
    const systemNotifications = users.map((u) => ({
      user: u._id,
      title: subject,
      message,
      type: "system",
      actionUrl: "/dashboard",
    }));
    const created = await Notification.insertMany(systemNotifications);
    created.forEach((doc) => {
      publishNotification(doc.user.toString(), doc);
    });
  }

  return { message: `Broadcast sent to ${emails.length} users successfully` };
};
