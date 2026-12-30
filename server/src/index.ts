import express from "express";
import cors from "cors";
import { env } from "./config/env";
import { connectDB, disconnectDB, isDatabaseReady } from "./config/db";
import { ensureGlobalPaymentModes } from "./scripts/seedData";
import { createRateLimiter, requestContext, securityHeaders } from "./middleware/security.middleware";
import { errorHandler, notFoundHandler } from "./middleware/error.middleware";
import { logger } from "./utils/logger";
import authRoutes from "./routes/auth.routes";
import transactionRoutes from "./routes/transaction.routes";
import categoryRoutes from "./routes/category.routes";
import adminRoutes from "./routes/admin.routes";
import notificationRoutes from "./routes/notification.routes";
import paymentModeRoutes from "./routes/paymentMode.routes";

const app = express();
app.disable("x-powered-by");
app.set("trust proxy", 1);

app.use(requestContext);
app.use(securityHeaders);
app.use(
  cors({
    origin: (origin, callback) => {
      // Allow non-browser requests (curl, mobile workers, same-origin)
      if (!origin) return callback(null, true);
      if (env.corsOrigins.includes("*") || env.corsOrigins.includes(origin)) {
        return callback(null, true);
      }
      if (!env.isProduction && /^http:\/\/(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+)(:\d+)?$/.test(origin)) {
        return callback(null, true);
      }
      return callback(new Error("Origin not allowed by CORS"));
    },
    credentials: true,
    maxAge: 86400, // Cache CORS preflight for 24h to cut OPTIONS traffic in half
    allowedHeaders: [
      "Content-Type",
      "Authorization",
      "Idempotency-Key",
      "X-Request-Id",
      "X-Client-Type",
      "X-Requested-With",
    ],
    exposedHeaders: ["X-Request-Id", "Idempotency-Replayed"],
  })
);
app.use(express.json({ limit: "1mb" }));
app.use(
  "/api",
  createRateLimiter({
    windowMs: 60 * 1000,
    max: 300,
    keyPrefix: "api_global",
  })
);

app.get("/", (_req, res) => {
  res.send("Wealthy API is running...");
});

app.get("/health", (_req, res) => {
  const dbReady = isDatabaseReady();
  res.status(dbReady ? 200 : 503).json({
    status: dbReady ? "ok" : "degraded",
    db: dbReady ? "connected" : "disconnected",
    uptimeSec: Math.round(process.uptime()),
    timestamp: new Date().toISOString(),
  });
});

app.get("/ready", (_req, res) => {
  if (!isDatabaseReady()) {
    res.status(503).json({ status: "not_ready", db: "disconnected" });
    return;
  }
  res.status(200).json({ status: "ready", db: "connected" });
});

app.use("/api/auth", authRoutes);
app.use("/api/transactions", transactionRoutes);
app.use("/api/categories", categoryRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/notifications", notificationRoutes);
app.use("/api/payment-modes", paymentModeRoutes);

app.use(notFoundHandler);
app.use(errorHandler);

const startServer = async () => {
  await connectDB();
  await ensureGlobalPaymentModes().catch((err) =>
    logger.warn("global_payment_modes_seed_failed", { error: err })
  );

  const server = app.listen(env.port, "0.0.0.0", () => {
    logger.info("server_started", {
      environment: env.nodeEnv,
      port: env.port,
      defaultTimezone: env.defaultTimezone,
    });
  });

  const shutdown = (signal: string) => {
    logger.info("server_shutdown_initiated", { signal });
    server.close(async () => {
      try {
        await disconnectDB();
        process.exit(0);
      } catch (err) {
        logger.error("shutdown_error", { error: err });
        process.exit(1);
      }
    });
    setTimeout(() => process.exit(1), 10_000).unref?.();
  };

  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
};

startServer().catch((err) => {
  logger.error("server_boot_failed", { error: err });
  process.exit(1);
});
