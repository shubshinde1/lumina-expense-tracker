import { Response } from "express";
import { AuthRequest } from "../middleware/auth.middleware";
import { asyncHandler } from "../middleware/error.middleware";
import * as paymentModeService from "../services/paymentMode.service";

export const getPaymentModes = asyncHandler(async (req: AuthRequest, res: Response) => {
  const modes = await paymentModeService.getPaymentModes(req.user._id.toString(), req.query.updatedSince);
  res.status(200).json(modes);
});

export const createPaymentMode = asyncHandler(async (req: AuthRequest, res: Response) => {
  const mode = await paymentModeService.createPaymentMode(req.user._id.toString(), req.body?.name);
  res.status(201).json(mode);
});

export const updatePaymentMode = asyncHandler(async (req: AuthRequest, res: Response) => {
  const mode = await paymentModeService.updatePaymentMode(
    req.user._id.toString(),
    String(req.params.id),
    req.body?.name
  );
  res.status(200).json(mode);
});

export const deletePaymentMode = asyncHandler(async (req: AuthRequest, res: Response) => {
  const result = await paymentModeService.deletePaymentMode(req.user._id.toString(), String(req.params.id));
  res.status(200).json(result);
});

export const addSubPaymentMode = asyncHandler(async (req: AuthRequest, res: Response) => {
  const mode = await paymentModeService.addSubPaymentMode(
    req.user._id.toString(),
    String(req.params.id),
    req.body?.name
  );
  res.status(201).json(mode);
});

export const updateSubPaymentMode = asyncHandler(async (req: AuthRequest, res: Response) => {
  const mode = await paymentModeService.updateSubPaymentMode(
    req.user._id.toString(),
    String(req.params.modeId),
    String(req.params.subId),
    req.body?.name
  );
  res.status(200).json(mode);
});

export const deleteSubPaymentMode = asyncHandler(async (req: AuthRequest, res: Response) => {
  const mode = await paymentModeService.deleteSubPaymentMode(
    req.user._id.toString(),
    String(req.params.modeId),
    String(req.params.subId)
  );
  res.status(200).json(mode);
});
