import { Request, Response, NextFunction } from "express";
import { createRemoteJWKSet, jwtVerify } from "jose";
import User, { IUser, UserRole } from "../models/User.js";

// ১. সাধারণ Request-এর সাথে user যোগ করে নতুন টাইপ তৈরি
export interface AuthRequest extends Request {
  user?: IUser;
}

const jwksUrl = process.env.AUTH_JWKS_URL || "http://localhost:3000/api/auth/jwks";
const JWKS = createRemoteJWKSet(new URL(jwksUrl));

export const verifyAuth = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      res.status(401).json({ success: false, message: "Please log in first" });
      return;
    }

    const token = authHeader.split(" ")[1];
    const { payload } = await jwtVerify(token, JWKS, {
      issuer: process.env.AUTH_ISSUER || "http://localhost:3000",
    });

    const userId = payload.sub;
    if (!userId) {
      res.status(401).json({ success: false, message: "Invalid token" });
      return;
    }

    const user = await User.findById(userId);
    if (!user) {
      res.status(401).json({ success: false, message: "User not found" });
      return;
    }

    if (user.status !== "active") {
      res.status(403).json({
        success: false,
        message: `Access blocked. Your account is ${user.status}.`,
      });
      return;
    }

    // ২. (req as AuthRequest).user-এ ইউজার সেভ করা
    (req as AuthRequest).user = user;
    next();
  } catch (error) {
    console.error("Auth error:", error);
    res.status(401).json({ success: false, message: "Invalid or expired token" });
  }
};

export const requireRole = (...allowedRoles: UserRole[]) => {
  return (req: Request, res: Response, next: NextFunction): void => {
    const currentUser = (req as AuthRequest).user;
    if (!currentUser) {
      res.status(401).json({ success: false, message: "Unauthorized" });
      return;
    }

    const hasPermission = allowedRoles.includes(currentUser.role);
    if (!hasPermission) {
      res.status(403).json({ success: false, message: "You do not have permission" });
      return;
    }

    next();
  };
};