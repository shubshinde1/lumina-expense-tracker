import mongoose from "mongoose";
import { env } from "./env";
import { logger } from "../utils/logger";

export const connectDB = async (): Promise<void> => {
  const conn = await mongoose.connect(env.mongodbUri, {
    serverSelectionTimeoutMS: 10000,
  });
  logger.info("MongoDB connected", { host: conn.connection.host, db: conn.connection.name });
};

export const disconnectDB = async (): Promise<void> => {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
    logger.info("MongoDB disconnected");
  }
};

export const isDatabaseReady = (): boolean => mongoose.connection.readyState === 1;
