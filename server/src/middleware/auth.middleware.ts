import jwt from "jsonwebtoken";
import { Request, Response, NextFunction } from "express";
import { User } from "../models/User";
import { env } from "../config/env";
import { ForbiddenError, UnauthorizedError } from "../utils/errors";
import { logger } from "../utils/logger";

export interface AuthRequest extends Request {
  user?: any;
  currentSessionId?: string;
}

const SESSION_TOUCH_INTERVAL_MS = 5 * 60 * 1000;

export const protect = async (req: AuthRequest, _res: Response, next: NextFunction) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return next(new UnauthorizedError("Not authorized, no token", "NO_TOKEN"));
  }

  try {
    const token = authHeader.split(" ")[1];
    const decoded = jwt.verify(token, env.jwtSecret) as {
      id: string;
      sessionId?: string;
      tokenVersion?: number;
      type?: string;
    };

    // Accept new access tokens (`type === "access"`) or legacy APK tokens without `type`
    if (decoded.type && decoded.type !== "access") {
      return next(new UnauthorizedError("Invalid token type", "INVALID_TOKEN_TYPE"));
    }

    const user = await User.findById(decoded.id).select("-password");
    if (!user) {
      return next(new UnauthorizedError("Not authorized, token failed", "USER_NOT_FOUND"));
    }

    if (user.isSuspended) {
      return next(new ForbiddenError("Your account is suspended. Access denied.", "ACCOUNT_SUSPENDED"));
    }

    const clientTokenVersion = decoded.tokenVersion !== undefined ? decoded.tokenVersion : 0;
    if ((user.tokenVersion || 0) !== clientTokenVersion) {
      return next(new UnauthorizedError("Session expired or invalid, please log in again", "TOKEN_REVOKED"));
    }

    if (decoded.sessionId) {
      const session = user.sessions?.find((s: any) => s._id === decoded.sessionId);
      if (!session) {
        return next(
          new UnauthorizedError("Session expired or terminated. Please log in again.", "SESSION_REVOKED")
        );
      }

      req.currentSessionId = decoded.sessionId;
      (user as any).currentSessionId = decoded.sessionId;

      // Best-effort throttled lastUsed update
      const lastUsedMs = session.lastUsed ? new Date(session.lastUsed).getTime() : 0;
      if (Date.now() - lastUsedMs > SESSION_TOUCH_INTERVAL_MS) {
        User.updateOne(
          { _id: user._id, "sessions._id": decoded.sessionId },
          { $set: { "sessions.$.lastUsed": new Date() } }
        ).catch((err) => logger.warn("failed_to_touch_session", { error: err }));
      }
    }

    req.user = user;
    next();
  } catch (error) {
    logger.warn("auth_token_failed", { requestId: req.requestId, error });
    next(new UnauthorizedError("Not authorized, token failed", "INVALID_TOKEN"));
  }
};

export const admin = (req: AuthRequest, _res: Response, next: NextFunction) => {
  if (req.user && req.user.role === "admin") {
    return next();
  }
  return next(new ForbiddenError("Not authorized as an admin", "ADMIN_REQUIRED"));
};
