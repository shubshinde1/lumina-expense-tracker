import crypto from "crypto";
import { Response } from "express";
import { logger } from "../utils/logger";

const TICKET_TTL_MS = 30_000;
const HEARTBEAT_INTERVAL_MS = 25_000;
const MAX_STREAMS_PER_USER = 5;

interface StreamTicket {
  userId: string;
  expiresAt: number;
}

const tickets = new Map<string, StreamTicket>();
const userStreams = new Map<string, Set<Response>>();

const pruneExpiredTickets = () => {
  const now = Date.now();
  for (const [key, entry] of tickets.entries()) {
    if (entry.expiresAt <= now) tickets.delete(key);
  }
};

const cleanupInterval = setInterval(pruneExpiredTickets, 60_000);
cleanupInterval.unref?.();

/**
 * Issues a short-lived, single-use SSE stream ticket so long-lived JWTs
 * never appear in URL query strings or proxy access logs.
 */
export const issueStreamTicket = (userId: string): string => {
  pruneExpiredTickets();
  const ticket = crypto.randomBytes(24).toString("base64url");
  tickets.set(ticket, { userId, expiresAt: Date.now() + TICKET_TTL_MS });
  return ticket;
};

export const consumeStreamTicket = (ticket: string): string | null => {
  const entry = tickets.get(ticket);
  if (!entry) return null;
  tickets.delete(ticket); // single-use
  if (entry.expiresAt <= Date.now()) return null;
  return entry.userId;
};

export const registerNotificationStream = (userId: string, res: Response): void => {
  let streams = userStreams.get(userId);
  if (!streams) {
    streams = new Set<Response>();
    userStreams.set(userId, streams);
  }

  // Cap concurrent SSE streams per user by closing the oldest one
  if (streams.size >= MAX_STREAMS_PER_USER) {
    const oldest = streams.values().next().value;
    if (oldest) {
      streams.delete(oldest);
      try {
        oldest.end();
      } catch {}
    }
  }

  streams.add(res);

  const heartbeat = setInterval(() => {
    try {
      res.write(": ping\n\n");
    } catch {
      clearInterval(heartbeat);
    }
  }, HEARTBEAT_INTERVAL_MS);
  heartbeat.unref?.();

  res.on("close", () => {
    clearInterval(heartbeat);
    const current = userStreams.get(userId);
    if (current) {
      current.delete(res);
      if (current.size === 0) userStreams.delete(userId);
    }
  });

  logger.debug("sse_stream_connected", { userId, activeForUser: streams.size });
};

const writeEvent = (userId: string, event: string, data: unknown): void => {
  const streams = userStreams.get(userId);
  if (!streams || streams.size === 0) return;

  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of Array.from(streams)) {
    try {
      res.write(payload);
    } catch {
      streams.delete(res);
    }
  }
  if (streams.size === 0) {
    userStreams.delete(userId);
  }
};

export const publishNotification = (userId: string, notification: any): void => {
  try {
    const serialized = notification?.toObject ? notification.toObject() : notification;
    writeEvent(userId, "notification", serialized);
  } catch (err) {
    logger.warn("sse_publish_failed", { userId, error: err });
  }
};

export const publishNotificationsRefresh = (userId: string): void => {
  try {
    writeEvent(userId, "refresh", { ts: Date.now() });
  } catch (err) {
    logger.warn("sse_refresh_publish_failed", { userId, error: err });
  }
};
