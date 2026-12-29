import mongoose from "mongoose";

const subPaymentModeSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
});

const paymentModeSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: false },
    isGlobal: { type: Boolean, default: false },
    subPaymentModes: [subPaymentModeSchema],
    deleted: { type: Boolean, default: false },
  },
  { timestamps: true }
);

paymentModeSchema.index({ user: 1, deleted: 1 });
paymentModeSchema.index({ isGlobal: 1, deleted: 1 });
paymentModeSchema.index(
  { name: 1, isGlobal: 1 },
  {
    unique: true,
    partialFilterExpression: { isGlobal: true, deleted: false },
  }
);

export const PaymentMode = mongoose.model("PaymentMode", paymentModeSchema);
