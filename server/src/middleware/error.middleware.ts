import { Request, Response, NextFunction, RequestHandler } from "express";
import mongoose from "mongoose";
import { AppError, NotFoundError } from "../utils/errors";
import { logger } from "../utils/logger";
import { env } from "../config/env";

export const asyncHandler =
  (fn: (req: any, res: Response, next: NextFunction) => Promise<any>): RequestHandler =>
  (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };

export const notFoundHandler = (req: Request, _res: Response, next: NextFunction) => {
  next(new NotFoundError(`Route not found: ${req.method} ${req.originalUrl}`, "ROUTE_NOT_FOUND"));
};

export const errorHandler = (err: any, req: Request, res: Response, _next: NextFunction) => {
  let statusCode = 500;
  let code = "INTERNAL_ERROR";
  let message = "Internal server error";
  let details: unknown;

  if (err instanceof AppError) {
    statusCode = err.statusCode;
    code = err.code;
    message = err.message;
    details = err.details;
  } else if (err instanceof mongoose.Error.CastError) {
    statusCode = 400;
    code = "INVALID_ID";
    message = `Invalid value for field "${err.path}".`;
  } else if (err instanceof mongoose.Error.ValidationError) {
    statusCode = 400;
    code = "VALIDATION_ERROR";
    message = Object.values(err.errors)
      .map((e) => e.message)
      .join(", ");
  } else if (err?.code === 11000) {
    statusCode = 409;
    code = "DUPLICATE_KEY";
    const field = Object.keys(err.keyPattern || {})[0] || "resource";
    message = `A record with this ${field} already exists.`;
  } else if (err?.name === "JsonWebTokenError" || err?.name === "TokenExpiredError") {
    statusCode = 401;
    code = "INVALID_TOKEN";
    message = "Not authorized, token failed";
  } else if (err instanceof SyntaxError && "body" in err) {
    statusCode = 400;
    code = "INVALID_JSON";
    message = "Malformed JSON request body.";
  }

  logger.error("request_error", {
    requestId: req.requestId,
    method: req.method,
    path: req.originalUrl.split("?")[0],
    statusCode,
    code,
    error: err,
  });

  const payload: Record<string, unknown> = { message, code };
  if (details !== undefined) payload.details = details;
  if (req.requestId) payload.requestId = req.requestId;
  if (!env.isProduction && statusCode >= 500 && err?.message) {
    payload.debug = err.message;
  }

  res.status(statusCode).json(payload);
};
