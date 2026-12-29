import mongoose from "mongoose";

const transactionSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    type: { type: String, enum: ["income", "expense"], required: true },
    amount: { type: Number, required: true, min: 0.01 },
    description: { type: String, trim: true, default: "" },
    date: { type: Date, default: Date.now, required: true },
    category: { type: mongoose.Schema.Types.ObjectId, ref: "Category", required: true },
    subcategory: { type: mongoose.Schema.Types.ObjectId },
    location: {
      lat: { type: Number },
      lng: { type: Number },
      address: { type: String },
    },
    paymentMode: { type: String, default: "UPI", trim: true },
    subPaymentMode: { type: String, trim: true },
    smsHash: { type: String, trim: true },
    deleted: { type: Boolean, default: false },
  },
  { timestamps: true }
);

// Fast dashboard/history queries
transactionSchema.index({ user: 1, deleted: 1, date: -1 });
// Fast delta sync cursor queries
transactionSchema.index({ user: 1, updatedAt: 1, _id: 1 });
// Fast category usage checks
transactionSchema.index({ user: 1, category: 1, deleted: 1 });
// Domain-level SMS deduplication (independent of Notification collection)
transactionSchema.index(
  { user: 1, smsHash: 1 },
  {
    unique: true,
    partialFilterExpression: { smsHash: { $type: "string", $gt: "" } },
  }
);

export const Transaction = mongoose.model("Transaction", transactionSchema);
