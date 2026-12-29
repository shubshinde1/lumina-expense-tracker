import jwt from "jsonwebtoken";
import { env } from "../config/env";

export const generateToken = (id: string, sessionId: string, tokenVersion = 0): string => {
  return jwt.sign({ id, sessionId, tokenVersion }, env.jwtSecret, {
    expiresIn: env.jwtExpiresIn as jwt.SignOptions["expiresIn"],
  });
};
