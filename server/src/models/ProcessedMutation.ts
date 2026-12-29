import mongoose from "mongoose";

const processedMutationSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    method: { type: String, required: true, uppercase: true },
    path: { type: String, required: true },
    key: { type: String, required: true },
    state: { type: String, enum: ["in_progress", "completed"], default: "in_progress" },
    statusCode: { type: Number },
    responseBody: { type: mongoose.Schema.Types.Mixed },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true }
);

// Composite uniqueness prevents cross-user collisions & double execution
processedMutationSchema.index({ userId: 1, method: 1, path: 1, key: 1 }, { unique: true });
processedMutationSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const ProcessedMutation = mongoose.model("ProcessedMutation", processedMutationSchema);
