import { PaymentMode } from "../models/PaymentMode";
import { logger } from "../utils/logger";

export const DEFAULT_PAYMENT_MODES = ["Cash", "UPI", "Net Banking", "Credit Card", "Debit Card"];

export const ensureGlobalPaymentModes = async (): Promise<void> => {
  await Promise.all(
    DEFAULT_PAYMENT_MODES.map((name) =>
      PaymentMode.updateOne(
        { name, isGlobal: true },
        { $setOnInsert: { name, isGlobal: true, deleted: false } },
        { upsert: true }
      )
    )
  );
  logger.info("global_payment_modes_seeded", { count: DEFAULT_PAYMENT_MODES.length });
};
