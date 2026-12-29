import mongoose from "mongoose";

const subcategorySchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
});

const categorySchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    icon: { type: String, default: "wallet" },
    color: { type: String, default: "#6bfe9c" },
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: false },
    isGlobal: { type: Boolean, default: false },
    type: { type: String, enum: ["income", "expense"], required: true },
    subcategories: [subcategorySchema],
    deleted: { type: Boolean, default: false },
  },
  { timestamps: true }
);

categorySchema.index({ user: 1, deleted: 1 });
categorySchema.index({ isGlobal: 1, deleted: 1 });
categorySchema.index({ updatedAt: 1, _id: 1 });

export const Category = mongoose.model("Category", categorySchema);
