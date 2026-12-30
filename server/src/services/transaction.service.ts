import { Transaction } from "../models/Transaction";
import { Category } from "../models/Category";
import { Notification } from "../models/Notification";
import { User } from "../models/User";
import { parseTransactionText } from "./smsParser.service";
import { buildDateRangeFilter, parseUpdatedSince } from "../utils/dateUtils";
import { BadRequestError, ForbiddenError, NotFoundError } from "../utils/errors";
import {
  assertObjectId,
  assertPositiveAmount,
  assertTransactionType,
  escapeRegex,
  isValidObjectId,
  sanitizeLocation,
} from "../utils/validators";
import { logger } from "../utils/logger";
import { publishNotification, publishNotificationsRefresh } from "./notificationHub";

const resolveValidCategoryAndSub = async (
  userId: any,
  type: "income" | "expense",
  rawCategory: unknown,
  rawSubcategory: unknown,
  allowFallback = false
): Promise<{ categoryId: string; subcategoryId?: string }> => {
  let categoryDoc: any = null;

  if (isValidObjectId(rawCategory)) {
    categoryDoc = await Category.findOne({
      _id: rawCategory,
      deleted: { $ne: true },
      $or: [{ user: userId }, { isGlobal: true }],
    });
  }

  if (!categoryDoc && allowFallback) {
    categoryDoc =
      (await Category.findOne({
        deleted: { $ne: true },
        type,
        $or: [{ user: userId }, { isGlobal: true }],
      })) ||
      (await Category.findOne({
        deleted: { $ne: true },
        $or: [{ user: userId }, { isGlobal: true }],
      }));
  }

  if (!categoryDoc) {
    throw new BadRequestError("Please select a valid category.", "INVALID_CATEGORY");
  }

  let subcategoryId: string | undefined;
  if (isValidObjectId(rawSubcategory)) {
    const exists = categoryDoc.subcategories?.some((s: any) => s._id.toString() === rawSubcategory);
    if (exists) {
      subcategoryId = rawSubcategory;
    }
  }

  return { categoryId: categoryDoc._id.toString(), subcategoryId };
};

const createSmsNotificationIfMissing = async (
  userId: any,
  transaction: any,
  rawSms: string,
  smsHash: string,
  title: string,
  message: string
) => {
  try {
    const existing = smsHash
      ? await Notification.findOne({ user: userId, type: "transaction", "metadata.smsHash": smsHash })
      : await Notification.findOne({ user: userId, type: "transaction", "metadata.smsText": rawSms });

    if (!existing) {
      const created = await Notification.create({
        user: userId,
        title,
        message,
        type: "transaction",
        actionUrl: "/dashboard/history",
        metadata: {
          amount: String(transaction.amount),
          description: String(transaction.description || "SMS"),
          type: transaction.type,
          smsText: rawSms,
          smsHash,
          transactionId: transaction._id.toString(),
        },
      });
      publishNotification(userId.toString(), created);
    }
  } catch (err) {
    logger.warn("sms_notification_create_failed", { error: err });
  }
};

export const getDashboardSummary = async (userId: any) => {
  const activeFilter = { user: userId, deleted: { $ne: true } };

  const [transactions, totals] = await Promise.all([
    Transaction.find(activeFilter)
      .sort({ date: -1 })
      .limit(5)
      .populate("category", "name icon color subcategories"),
    Transaction.aggregate([
      { $match: activeFilter },
      { $group: { _id: "$type", total: { $sum: "$amount" } } },
    ]),
  ]);

  let income = 0;
  let expense = 0;
  totals.forEach((t) => {
    if (t._id === "income") income = t.total;
    if (t._id === "expense") expense = t.total;
  });

  return {
    balance: income - expense,
    income,
    expense,
    recentTransactions: transactions,
  };
};

export const addTransaction = async (userId: any, body: Record<string, any>) => {
  const type = assertTransactionType(body.type);
  const amount = assertPositiveAmount(body.amount);
  const description = typeof body.description === "string" ? body.description.trim().slice(0, 200) : "";
  const dateObj = body.date ? new Date(body.date) : new Date();
  if (Number.isNaN(dateObj.getTime())) {
    throw new BadRequestError("Invalid transaction date.", "INVALID_DATE");
  }

  const smsHash = typeof body.metadata?.smsHash === "string" ? body.metadata.smsHash.trim() : "";
  const rawSms = typeof body.metadata?.rawSms === "string" ? body.metadata.rawSms : "";

  // Domain-level SMS deduplication anchored on Transaction (independent of Notifications)
  if (smsHash) {
    const existingTx = await Transaction.findOne({ user: userId, smsHash });
    if (existingTx) {
      return existingTx;
    }
  }

  const { categoryId, subcategoryId } = await resolveValidCategoryAndSub(
    userId,
    type,
    body.category,
    body.subcategory,
    Boolean(smsHash) // allow fallback for SMS auto-ingest if client lacked category ID
  );

  const paymentMode =
    typeof body.paymentMode === "string" && body.paymentMode.trim()
      ? body.paymentMode.trim().slice(0, 60)
      : "UPI";
  const subPaymentMode =
    typeof body.subPaymentMode === "string" && body.subPaymentMode.trim()
      ? body.subPaymentMode.trim().slice(0, 60)
      : undefined;

  let transaction;
  try {
    transaction = await Transaction.create({
      user: userId,
      type,
      amount,
      description,
      date: dateObj,
      category: categoryId,
      subcategory: subcategoryId,
      location: sanitizeLocation(body.location),
      paymentMode,
      subPaymentMode,
      smsHash: smsHash || undefined,
    });
  } catch (err: any) {
    // Handle concurrent duplicate SMS insert cleanly
    if (err?.code === 11000 && smsHash) {
      const existingTx = await Transaction.findOne({ user: userId, smsHash });
      if (existingTx) return existingTx;
    }
    throw err;
  }

  if (smsHash || rawSms) {
    const isIncome = transaction.type === "income";
    const label = description || "SMS";
    await createSmsNotificationIfMissing(
      userId,
      transaction,
      rawSms,
      smsHash,
      isIncome ? "Credited (Income)" : "Debited (Spend)",
      `Logged ${isIncome ? "income" : "spend"} of ₹${transaction.amount} at ${label}.`
    );
  }

  return transaction;
};

export const getTransactions = async (
  userId: any,
  queryParams: Record<string, any>,
  userTimezone?: string
) => {
  const { page, limit, type, startDate, endDate, search, updatedSince, tz } = queryParams;

  const sinceDate = parseUpdatedSince(updatedSince);
  if (sinceDate) {
    // Delta sync includes soft-deleted tombstones so clients purge them
    return Transaction.find({
      user: userId,
      updatedAt: { $gt: sinceDate },
    })
      .sort({ updatedAt: 1, _id: 1 })
      .populate("category", "name icon color subcategories");
  }

  const query: Record<string, any> = { user: userId, deleted: { $ne: true } };

  if (type === "income" || type === "expense") {
    query.type = type;
  }

  const dateFilter = buildDateRangeFilter(startDate, endDate, tz || userTimezone);
  if (dateFilter) {
    query.date = dateFilter;
  }

  if (typeof search === "string" && search.trim() !== "") {
    const safeRegex = new RegExp(escapeRegex(search.trim().slice(0, 100)), "i");
    query.$or = [
      { description: safeRegex },
      { paymentMode: safeRegex },
      { "location.address": safeRegex },
    ];
  }

  if (page !== undefined) {
    const pageNum = Math.max(1, parseInt(String(page), 10) || 1);
    const limitNum = Math.min(200, Math.max(1, parseInt(String(limit), 10) || 20));
    const skipNum = (pageNum - 1) * limitNum;

    const [transactions, total, sumResult] = await Promise.all([
      Transaction.find(query)
        .sort({ date: -1 })
        .skip(skipNum)
        .limit(limitNum)
        .populate("category", "name icon color subcategories"),
      Transaction.countDocuments(query),
      Transaction.aggregate([
        { $match: query },
        {
          $group: {
            _id: null,
            totalIncome: { $sum: { $cond: [{ $eq: ["$type", "income"] }, "$amount", 0] } },
            totalExpense: { $sum: { $cond: [{ $eq: ["$type", "expense"] }, "$amount", 0] } },
          },
        },
      ]),
    ]);

    const totalBalance = sumResult.length > 0 ? sumResult[0].totalIncome - sumResult[0].totalExpense : 0;
    return {
      transactions,
      total,
      totalBalance,
      page: pageNum,
      pages: Math.ceil(total / limitNum),
    };
  }

  return Transaction.find(query)
    .sort({ date: -1 })
    .populate("category", "name icon color subcategories");
};

export const getTransactionById = async (userId: any, rawId: string) => {
  const id = assertObjectId(rawId, "transaction ID");
  const transaction = await Transaction.findOne({ _id: id, user: userId, deleted: { $ne: true } }).populate(
    "category",
    "name icon color subcategories"
  );
  if (!transaction) {
    throw new NotFoundError("Transaction not found");
  }
  return transaction;
};

export const updateTransaction = async (userId: any, rawId: string, body: Record<string, any>) => {
  const id = assertObjectId(rawId, "transaction ID");
  const existing = await Transaction.findOne({ _id: id, user: userId, deleted: { $ne: true } });
  if (!existing) {
    throw new NotFoundError("Transaction not found");
  }

  const nextType = body.type !== undefined ? assertTransactionType(body.type) : (existing.type as "income" | "expense");
  const updates: Record<string, any> = { type: nextType };

  if (body.amount !== undefined) updates.amount = assertPositiveAmount(body.amount);
  if (body.description !== undefined) {
    updates.description = typeof body.description === "string" ? body.description.trim().slice(0, 200) : "";
  }
  if (body.date !== undefined) {
    const parsedDate = new Date(body.date);
    if (Number.isNaN(parsedDate.getTime())) {
      throw new BadRequestError("Invalid transaction date.", "INVALID_DATE");
    }
    updates.date = parsedDate;
  }
  if (body.category !== undefined || body.subcategory !== undefined) {
    const { categoryId, subcategoryId } = await resolveValidCategoryAndSub(
      userId,
      nextType,
      body.category !== undefined ? body.category : existing.category?.toString(),
      body.subcategory
    );
    updates.category = categoryId;
    updates.subcategory = subcategoryId;
  }
  if (body.location !== undefined) {
    updates.location = sanitizeLocation(body.location);
  }
  if (typeof body.paymentMode === "string" && body.paymentMode.trim()) {
    updates.paymentMode = body.paymentMode.trim().slice(0, 60);
  }
  if (body.subPaymentMode !== undefined) {
    updates.subPaymentMode =
      typeof body.subPaymentMode === "string" && body.subPaymentMode.trim()
        ? body.subPaymentMode.trim().slice(0, 60)
        : undefined;
  }

  const updated = await Transaction.findOneAndUpdate(
    { _id: id, user: userId, deleted: { $ne: true } },
    { $set: updates },
    { new: true }
  );
  if (!updated) {
    throw new NotFoundError("Transaction not found");
  }
  return updated;
};

export const deleteTransaction = async (userId: any, rawId: string) => {
  const id = assertObjectId(rawId, "transaction ID");
  const transaction = await Transaction.findOneAndUpdate(
    { _id: id, user: userId, deleted: { $ne: true } },
    { $set: { deleted: true } },
    { new: true }
  );
  if (!transaction) {
    throw new NotFoundError("Transaction not found");
  }
  return { message: "Transaction removed" };
};

export const autoLogSmsTransaction = async (user: any, body: Record<string, any>) => {
  const actualSmsText = typeof body.smsText === "string" ? body.smsText : typeof body.rawSms === "string" ? body.rawSms : "";
  const smsHash = typeof body.smsHash === "string" ? body.smsHash.trim() : "";

  if (!actualSmsText.trim()) {
    throw new BadRequestError("SMS text is required.", "MISSING_SMS_TEXT");
  }

  if (user.settings?.smsParserActive === false) {
    throw new BadRequestError("SMS parser is deactivated in settings.", "SMS_PARSER_DISABLED");
  }

  const userId = user._id;

  // Domain-level dedup anchored on Transaction.smsHash
  if (smsHash) {
    const existingTx = await Transaction.findOne({ user: userId, smsHash }).populate(
      "category",
      "name icon color subcategories"
    );
    if (existingTx) {
      return {
        status: 200,
        data: { transaction: existingTx, message: "This transaction has already been logged." },
      };
    }
  }

  // Fallback dedup check against Notification for legacy records without Transaction.smsHash
  const existingNotif = smsHash
    ? await Notification.findOne({ user: userId, type: "transaction", "metadata.smsHash": smsHash })
    : await Notification.findOne({ user: userId, type: "transaction", "metadata.smsText": actualSmsText });

  if (existingNotif) {
    const metadata = existingNotif.metadata;
    const transactionId =
      metadata instanceof Map ? metadata.get("transactionId") : (metadata as any)?.transactionId;
    const existingTx = transactionId
      ? await Transaction.findById(transactionId).populate("category", "name icon color subcategories")
      : null;
    if (existingTx) {
      return {
        status: 200,
        data: { transaction: existingTx, message: "This transaction has already been logged." },
      };
    }
  }

  // Parse server-side if client didn't supply parsedTransaction; always validate result
  const parsed = body.parsedTransaction && typeof body.parsedTransaction === "object"
    ? body.parsedTransaction
    : await parseTransactionText(actualSmsText, userId);

  const type = parsed.direction === "income" || parsed.type === "income" ? "income" : "expense";
  const amount = assertPositiveAmount(parsed.amount);
  const description = String(parsed.merchant || parsed.description || "SMS Transaction").trim().slice(0, 200);
  const txDate = parsed.timestamp ? new Date(parsed.timestamp) : new Date();
  const validDate = Number.isNaN(txDate.getTime()) ? new Date() : txDate;

  const { categoryId, subcategoryId } = await resolveValidCategoryAndSub(
    userId,
    type,
    parsed.category,
    parsed.subcategory,
    true
  );

  const paymentMode =
    typeof (parsed.paymentType || parsed.paymentMode) === "string" &&
    String(parsed.paymentType || parsed.paymentMode).trim()
      ? String(parsed.paymentType || parsed.paymentMode).trim().slice(0, 60)
      : "UPI";

  logger.info("sms_auto_log_creating", {
    userId: userId.toString(),
    type,
    amount,
    hasHash: Boolean(smsHash),
  });

  const transaction = await Transaction.create({
    user: userId,
    type,
    amount,
    description,
    date: validDate,
    category: categoryId,
    subcategory: subcategoryId,
    paymentMode,
    smsHash: smsHash || undefined,
  });

  await createSmsNotificationIfMissing(
    userId,
    transaction,
    actualSmsText,
    smsHash,
    "Transaction Auto-Logged",
    `Logged ${type === "income" ? "income" : "spend"} of ₹${amount} at ${description} automatically via SMS.`
  );

  const populated = await Transaction.findById(transaction._id).populate(
    "category",
    "name icon color subcategories"
  );

  return {
    status: 201,
    data: { transaction: populated, parsedDetails: parsed },
  };
};

export const deleteAllTransactions = async (userId: any, rawPassword: unknown) => {
  if (typeof rawPassword !== "string" || !rawPassword) {
    throw new BadRequestError("Your login password is required to delete all transactions.", "PASSWORD_REQUIRED");
  }

  const user = await User.findById(userId);
  if (!user) {
    throw new NotFoundError("User not found");
  }

  const passwordOk = await (user as any).matchPassword(rawPassword);
  if (!passwordOk) {
    // Use 403 (not 401) so valid client sessions are not logged out on confirmation typo
    throw new ForbiddenError("Incorrect password. Your transaction data was not deleted.", "INVALID_PASSWORD");
  }

  // Soft-delete with updatedAt bump so delta sync wipes transactions on all other devices too.
  // Clear smsHash so future identical SMS alerts can still be logged cleanly.
  const result = await Transaction.updateMany(
    { user: userId, deleted: { $ne: true } },
    { $set: { deleted: true }, $unset: { smsHash: "" } }
  );

  // Clean up transaction alerts linked to wiped records
  await Notification.deleteMany({ user: userId, type: "transaction" });
  publishNotificationsRefresh(userId.toString());

  logger.info("user_deleted_all_transactions", {
    userId: userId.toString(),
    deletedCount: result.modifiedCount || 0,
  });

  return {
    message: "All transaction data has been permanently deleted.",
    deletedCount: result.modifiedCount || 0,
  };
};
