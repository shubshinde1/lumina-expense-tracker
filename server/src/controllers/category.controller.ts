import { Response } from "express";
import { AuthRequest } from "../middleware/auth.middleware";
import { asyncHandler } from "../middleware/error.middleware";
import * as categoryService from "../services/category.service";

export const getCategories = asyncHandler(async (req: AuthRequest, res: Response) => {
  const categories = await categoryService.getCategories(req.user._id.toString(), req.query.updatedSince);
  res.status(200).json(categories);
});

export const createCategory = asyncHandler(async (req: AuthRequest, res: Response) => {
  const category = await categoryService.createCategory(req.user._id.toString(), req.body || {});
  res.status(201).json(category);
});

export const updateCategory = asyncHandler(async (req: AuthRequest, res: Response) => {
  const category = await categoryService.updateCategory(
    req.user._id.toString(),
    String(req.params.id),
    req.body || {}
  );
  res.status(200).json(category);
});

export const deleteCategory = asyncHandler(async (req: AuthRequest, res: Response) => {
  const result = await categoryService.deleteCategory(req.user._id.toString(), String(req.params.id));
  res.status(200).json(result);
});

export const addSubcategory = asyncHandler(async (req: AuthRequest, res: Response) => {
  const category = await categoryService.addSubcategory(
    req.user._id.toString(),
    String(req.params.id),
    req.body?.name
  );
  res.status(201).json(category);
});

export const updateSubcategory = asyncHandler(async (req: AuthRequest, res: Response) => {
  const category = await categoryService.updateSubcategory(
    req.user._id.toString(),
    String(req.params.categoryId),
    String(req.params.subId),
    req.body?.name
  );
  res.status(200).json(category);
});

export const deleteSubcategory = asyncHandler(async (req: AuthRequest, res: Response) => {
  const category = await categoryService.deleteSubcategory(
    req.user._id.toString(),
    String(req.params.categoryId),
    String(req.params.subId)
  );
  res.status(200).json(category);
});
