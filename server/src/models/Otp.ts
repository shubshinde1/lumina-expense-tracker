import mongoose from "mongoose";

const otpSchema = new mongoose.Schema({
  email: { type: String, required: true, lowercase: true, trim: true },
  otp: { type: String, required: true },
  type: { type: String, enum: ["register", "reset", "login"], required: true },
  attempts: { type: Number, default: 0 },
  createdAt: { type: Date, default: Date.now, expires: 120 }, // auto-delete after 2 mins
});

otpSchema.index({ email: 1, type: 1 });

export const Otp = mongoose.model("Otp", otpSchema);
