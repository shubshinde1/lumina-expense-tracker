import { Response, NextFunction } from "express";
import { ProcessedMutation } from "../models/ProcessedMutation";
import { AuthRequest } from "./auth.middleware";
import { env } from "../config/env";
import { ConflictError } from "../utils/errors";
import { logger } from "../utils/logger";

export const checkIdempotency = async (req: AuthRequest, res: Response, next: NextFunction): Promise<void> => {
  const rawKey = req.headers["idempotency-key"];
  const key = typeof rawKey === "string" ? rawKey.trim() : "";
  if (!key || key.length > 128) {
    return next();
  }

  const userId = req.user?._id;
  if (!userId) {
    return next();
  }

  const method = req.method.toUpperCase();
  const path = req.originalUrl.split("?")[0];
  const filter = { userId, method, path, key };
  const expiresAt = new Date(Date.now() + env.idempotencyTtlMs);

  let recordId: unknown = null;

  try {
    // Atomically claim this idempotency key before invoking the handler
    const created = await ProcessedMutation.create({
      ...filter,
      state: "in_progress",
      expiresAt,
    });
    recordId = created._id;
  } catch (err: any) {
    if (err?.code === 11000) {
      const existing = await ProcessedMutation.findOne(filter);
      if (existing) {
        if (existing.state === "completed" && typeof existing.statusCode === "number") {
          logger.debug("idempotency_replay", { requestId: req.requestId, key, path, method });
          res.setHeader("Idempotency-Replayed", "true");
          res.status(existing.statusCode).json(existing.responseBody);
          return;
        }
        next(new ConflictError("A request with this Idempotency-Key is already in progress.", "IDEMPOTENCY_IN_PROGRESS"));
        return;
      }
    }
    logger.warn("idempotency_claim_error", { requestId: req.requestId, error: err });
    return next();
  }

  let settled = false;
  const releaseLock = () => {
    if (settled || !recordId) return;
    settled = true;
    ProcessedMutation.deleteOne({ _id: recordId, state: "in_progress" }).catch((err) =>
      logger.warn("idempotency_release_failed", { error: err })
    );
  };

  // Release lock if connection closes prematurely or handler errors out
  res.on("close", () => {
    if (!res.writableEnded) {
      releaseLock();
    }
  });

  const originalJson = res.json.bind(res);
  res.json = ((body: any) => {
    res.json = originalJson;

    if (res.statusCode >= 200 && res.statusCode < 300) {
      settled = true;
      ProcessedMutation.updateOne(
        { _id: recordId },
        {
          $set: {
            state: "completed",
            statusCode: res.statusCode,
            responseBody: body,
            expiresAt: new Date(Date.now() + env.idempotencyTtlMs),
          },
        }
      ).catch((err) => logger.error("idempotency_persist_failed", { error: err }));
    } else {
      // Never cache 4xx/5xx responses so clients can fix/retry with the same key
      releaseLock();
    }

    return originalJson(body);
  }) as any;

  next();
};
