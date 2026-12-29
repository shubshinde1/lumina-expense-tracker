import { Category } from "../models/Category";
import { Transaction } from "../models/Transaction";
import { BadRequestError, NotFoundError } from "../utils/errors";
import { parseUpdatedSince } from "../utils/dateUtils";
import {
  assertNonEmptyString,
  assertObjectId,
  assertTransactionType,
} from "../utils/validators";

export const getCategories = async (userId: string, updatedSince?: unknown) => {
  const query: Record<string, any> = {
    $or: [{ user: userId }, { isGlobal: true }],
  };

  const sinceDate = parseUpdatedSince(updatedSince);
  if (sinceDate) {
    query.updatedAt = { $gt: sinceDate };
  } else {
    query.deleted = { $ne: true };
  }

  return Category.find(query).sort({ updatedAt: 1, _id: 1 });
};

export const createCategory = async (
  userId: string,
  body: { name?: unknown; icon?: unknown; color?: unknown; type?: unknown }
) => {
  const name = assertNonEmptyString(body.name, "Category name", 60);
  const type = assertTransactionType(body.type);
  const icon = typeof body.icon === "string" && body.icon.trim() ? body.icon.trim().slice(0, 60) : "wallet";
  const color =
    typeof body.color === "string" && /^#[0-9a-fA-F]{3,8}$/.test(body.color.trim())
      ? body.color.trim()
      : "#6bfe9c";

  return Category.create({ name, icon, color, type, user: userId, isGlobal: false });
};

export const updateCategory = async (
  userId: string,
  rawId: string,
  body: { name?: unknown; icon?: unknown; color?: unknown; type?: unknown }
) => {
  const id = assertObjectId(rawId, "category ID");
  const updates: Record<string, unknown> = {};

  if (body.name !== undefined) {
    updates.name = assertNonEmptyString(body.name, "Category name", 60);
  }
  if (body.type !== undefined) {
    updates.type = assertTransactionType(body.type);
  }
  if (typeof body.icon === "string" && body.icon.trim()) {
    updates.icon = body.icon.trim().slice(0, 60);
  }
  if (typeof body.color === "string" && /^#[0-9a-fA-F]{3,8}$/.test(body.color.trim())) {
    updates.color = body.color.trim();
  }

  if (Object.keys(updates).length === 0) {
    throw new BadRequestError("No valid fields provided for update.");
  }

  const category = await Category.findOneAndUpdate(
    { _id: id, user: userId, isGlobal: { $ne: true }, deleted: { $ne: true } },
    { $set: updates },
    { new: true }
  );

  if (!category) {
    throw new NotFoundError("Category not found");
  }
  return category;
};

export const deleteCategory = async (userId: string, rawId: string) => {
  const id = assertObjectId(rawId, "category ID");
  const txCount = await Transaction.countDocuments({
    user: userId,
    category: id,
    deleted: { $ne: true },
  });
  if (txCount > 0) {
    throw new BadRequestError(
      `Cannot delete: This category is consumed by ${txCount} transaction record(s).`,
      "CATEGORY_IN_USE"
    );
  }

  const category = await Category.findOneAndUpdate(
    { _id: id, user: userId, isGlobal: { $ne: true }, deleted: { $ne: true } },
    { $set: { deleted: true } },
    { new: true }
  );
  if (!category) {
    throw new NotFoundError("Category not found");
  }
  return { message: "Category deleted" };
};

export const addSubcategory = async (userId: string, rawCategoryId: string, rawName: unknown) => {
  const categoryId = assertObjectId(rawCategoryId, "category ID");
  const name = assertNonEmptyString(rawName, "Subcategory name", 60);

  const category = await Category.findOne({ _id: categoryId, user: userId, deleted: { $ne: true } });
  if (!category) {
    throw new NotFoundError("Category not found");
  }
  category.subcategories.push({ name, user: userId });
  await category.save();
  return category;
};

export const updateSubcategory = async (
  userId: string,
  rawCategoryId: string,
  rawSubId: string,
  rawName: unknown
) => {
  const categoryId = assertObjectId(rawCategoryId, "category ID");
  const subId = assertObjectId(rawSubId, "subcategory ID");
  const name = assertNonEmptyString(rawName, "Subcategory name", 60);

  const category = await Category.findOne({ _id: categoryId, user: userId, deleted: { $ne: true } });
  if (!category) {
    throw new NotFoundError("Category not found");
  }
  const sub = category.subcategories.id(subId) as any;
  if (!sub) {
    throw new NotFoundError("Subcategory not found");
  }
  sub.name = name;
  await category.save();
  return category;
};

export const deleteSubcategory = async (userId: string, rawCategoryId: string, rawSubId: string) => {
  const categoryId = assertObjectId(rawCategoryId, "category ID");
  const subId = assertObjectId(rawSubId, "subcategory ID");

  const txCount = await Transaction.countDocuments({
    user: userId,
    subcategory: subId,
    deleted: { $ne: true },
  });
  if (txCount > 0) {
    throw new BadRequestError(
      `Cannot delete: This subcategory is consumed by ${txCount} transaction record(s).`,
      "SUBCATEGORY_IN_USE"
    );
  }

  const category = await Category.findOne({ _id: categoryId, user: userId, deleted: { $ne: true } }) as any;
  if (!category) {
    throw new NotFoundError("Category not found");
  }
  const beforeLen = category.subcategories.length;
  category.subcategories = category.subcategories.filter((sub: any) => sub._id.toString() !== subId);
  if (category.subcategories.length === beforeLen) {
    throw new NotFoundError("Subcategory not found");
  }
  await category.save();
  return category;
};
