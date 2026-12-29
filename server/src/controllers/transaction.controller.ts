import { Response } from "express";
import { AuthRequest } from "../middleware/auth.middleware";
import { asyncHandler } from "../middleware/error.middleware";
import * as transactionService from "../services/transaction.service";
import { parseTransactionText } from "../services/smsParser.service";
import { BadRequestError } from "../utils/errors";

export const parseTransactionTextHelper = parseTransactionText;

export const getDashboardSummary = asyncHandler(async (req: AuthRequest, res: Response) => {
  const summary = await transactionService.getDashboardSummary(req.user._id);
  res.status(200).json(summary);
});

export const addTransaction = asyncHandler(async (req: AuthRequest, res: Response) => {
  const tx = await transactionService.addTransaction(req.user._id, req.body || {});
  res.status(201).json(tx);
});

export const getTransactions = asyncHandler(async (req: AuthRequest, res: Response) => {
  const result = await transactionService.getTransactions(
    req.user._id,
    req.query as Record<string, any>,
    req.user.timezone
  );
  res.status(200).json(result);
});

export const getTransaction = asyncHandler(async (req: AuthRequest, res: Response) => {
  const tx = await transactionService.getTransactionById(req.user._id, String(req.params.id));
  res.status(200).json(tx);
});

export const updateTransaction = asyncHandler(async (req: AuthRequest, res: Response) => {
  const tx = await transactionService.updateTransaction(req.user._id, String(req.params.id), req.body || {});
  res.status(200).json(tx);
});

export const deleteTransaction = asyncHandler(async (req: AuthRequest, res: Response) => {
  const result = await transactionService.deleteTransaction(req.user._id, String(req.params.id));
  res.status(200).json(result);
});

export const parseNaturalLanguage = asyncHandler(async (req: AuthRequest, res: Response) => {
  const text = req.body?.text;
  if (typeof text !== "string" || !text.trim()) {
    throw new BadRequestError("Text input is required");
  }
  const result = await parseTransactionText(text, req.user._id);
  res.status(200).json(result);
});

export const autoLogSmsTransaction = asyncHandler(async (req: AuthRequest, res: Response) => {
  const result = await transactionService.autoLogSmsTransaction(req.user, req.body || {});
  res.status(result.status).json(result.data);
});

export const deleteAllTransactions = asyncHandler(async (req: AuthRequest, res: Response) => {
  const result = await transactionService.deleteAllTransactions(req.user._id, req.body?.password);
  res.status(200).json(result);
});
