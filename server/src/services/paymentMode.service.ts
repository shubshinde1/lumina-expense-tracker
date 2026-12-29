import { PaymentMode } from "../models/PaymentMode";
import { NotFoundError } from "../utils/errors";
import { parseUpdatedSince } from "../utils/dateUtils";
import { assertNonEmptyString, assertObjectId } from "../utils/validators";

const filterSubModesForUser = (modeDoc: any, userId: string) => {
  const obj = modeDoc.toObject ? modeDoc.toObject() : modeDoc;
  obj.subPaymentModes = (obj.subPaymentModes || []).filter(
    (sub: any) => !sub.user || sub.user.toString() === userId
  );
  return obj;
};

export const getPaymentModes = async (userId: string, updatedSince?: unknown) => {
  const query: Record<string, any> = {
    $or: [{ user: userId }, { isGlobal: true }],
  };

  const sinceDate = parseUpdatedSince(updatedSince);
  if (sinceDate) {
    query.updatedAt = { $gt: sinceDate };
  } else {
    query.deleted = { $ne: true };
  }

  const modes = await PaymentMode.find(query).sort({ updatedAt: 1, _id: 1 });
  return modes.map((m) => filterSubModesForUser(m, userId.toString()));
};

export const createPaymentMode = async (userId: string, rawName: unknown) => {
  const name = assertNonEmptyString(rawName, "Payment mode name", 60);
  return PaymentMode.create({ name, user: userId, isGlobal: false });
};

export const updatePaymentMode = async (userId: string, rawId: string, rawName: unknown) => {
  const id = assertObjectId(rawId, "payment mode ID");
  const name = assertNonEmptyString(rawName, "Payment mode name", 60);

  const mode = await PaymentMode.findOneAndUpdate(
    { _id: id, user: userId, isGlobal: { $ne: true }, deleted: { $ne: true } },
    { $set: { name } },
    { new: true }
  );
  if (!mode) {
    throw new NotFoundError("Payment mode not found");
  }
  return filterSubModesForUser(mode, userId.toString());
};

export const deletePaymentMode = async (userId: string, rawId: string) => {
  const id = assertObjectId(rawId, "payment mode ID");
  const mode = await PaymentMode.findOneAndUpdate(
    { _id: id, user: userId, isGlobal: { $ne: true }, deleted: { $ne: true } },
    { $set: { deleted: true } },
    { new: true }
  );
  if (!mode) {
    throw new NotFoundError("Payment mode not found");
  }
  return { message: "Payment mode deleted" };
};

export const addSubPaymentMode = async (userId: string, rawModeId: string, rawName: unknown) => {
  const modeId = assertObjectId(rawModeId, "payment mode ID");
  const name = assertNonEmptyString(rawName, "Sub payment mode name", 60);

  const mode = await PaymentMode.findOne({
    _id: modeId,
    deleted: { $ne: true },
    $or: [{ user: userId }, { isGlobal: true }],
  });
  if (!mode) {
    throw new NotFoundError("Payment mode not found");
  }

  mode.subPaymentModes.push({ name, user: userId });
  await mode.save();
  return filterSubModesForUser(mode, userId.toString());
};

export const updateSubPaymentMode = async (
  userId: string,
  rawModeId: string,
  rawSubId: string,
  rawName: unknown
) => {
  const modeId = assertObjectId(rawModeId, "payment mode ID");
  const subId = assertObjectId(rawSubId, "sub payment mode ID");
  const name = assertNonEmptyString(rawName, "Sub payment mode name", 60);

  const mode = await PaymentMode.findOne({
    _id: modeId,
    deleted: { $ne: true },
    $or: [{ user: userId }, { isGlobal: true }],
  });
  if (!mode) {
    throw new NotFoundError("Payment mode not found");
  }

  const sub = (mode.subPaymentModes as any).id(subId);
  if (!sub || sub.user.toString() !== userId.toString()) {
    throw new NotFoundError("Sub payment mode not found or unauthorized");
  }

  sub.name = name;
  await mode.save();
  return filterSubModesForUser(mode, userId.toString());
};

export const deleteSubPaymentMode = async (userId: string, rawModeId: string, rawSubId: string) => {
  const modeId = assertObjectId(rawModeId, "payment mode ID");
  const subId = assertObjectId(rawSubId, "sub payment mode ID");

  const mode = await PaymentMode.findOne({
    _id: modeId,
    deleted: { $ne: true },
    $or: [{ user: userId }, { isGlobal: true }],
  });
  if (!mode) {
    throw new NotFoundError("Payment mode not found");
  }

  const sub = (mode.subPaymentModes as any).id(subId);
  if (!sub || sub.user.toString() !== userId.toString()) {
    throw new NotFoundError("Sub payment mode not found or unauthorized");
  }

  sub.deleteOne();
  await mode.save();
  return filterSubModesForUser(mode, userId.toString());
};
