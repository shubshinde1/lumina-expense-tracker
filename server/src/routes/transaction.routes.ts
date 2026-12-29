import express from "express";
import { protect } from "../middleware/auth.middleware";
import { checkIdempotency } from "../middleware/idempotency.middleware";
import { createRateLimiter } from "../middleware/security.middleware";
import { 
  getDashboardSummary, 
  addTransaction, 
  getTransactions, 
  deleteTransaction, 
  deleteAllTransactions,
  getTransaction, 
  updateTransaction,
  parseNaturalLanguage,
  autoLogSmsTransaction
} from "../controllers/transaction.controller";

const router = express.Router();

const destructiveActionLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 10,
  keyPrefix: "tx_delete_all",
  message: "Too many attempts. Please wait before trying again.",
});

router.get("/dashboard", protect, getDashboardSummary);
router.get("/", protect, getTransactions);
router.post("/", protect, checkIdempotency, addTransaction);
router.post("/parse", protect, parseNaturalLanguage);
router.post("/auto-log", protect, checkIdempotency, autoLogSmsTransaction);
router.post("/delete-all", protect, destructiveActionLimiter, deleteAllTransactions);
router.get("/:id", protect, getTransaction);
router.put("/:id", protect, checkIdempotency, updateTransaction);
router.delete("/:id", protect, checkIdempotency, deleteTransaction);

export default router;
