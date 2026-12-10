
import type {
  Request,
  Response,
  NextFunction,
} from "express";

import {
  createRemoteJWKSet,
  jwtVerify,
} from "jose";

import User from "../models/User.js";
import type { IUser, UserRole } from "../models/User.js";

// Add user information to Express Request
export interface AuthRequest extends Request {
  user?: IUser;
}

const jwksUrl =
  process.env.AUTH_JWKS_URL ||
  "http://localhost:3000/api/auth/jwks";

const JWKS = createRemoteJWKSet(new URL(jwksUrl));

// Check whether the user is logged in
export const verifyAuth = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const authHeader = req.headers.authorization;

    if (!authHeader?.startsWith("Bearer ")) {
      res.status(401).json({
        success: false,
        message: "Please log in first",
      });
      return;
    }

    const token = authHeader.slice(7);

    const { payload } = await jwtVerify(token, JWKS, {
      issuer:
        process.env.AUTH_ISSUER ||
        "http://localhost:3000",
    });

    const userId = payload.sub;

    if (!userId) {
      res.status(401).json({
        success: false,
        message: "Invalid token",
      });
      return;
    }

    const user = await User.findById(userId);

    if (!user) {
      res.status(401).json({
        success: false,
        message: "User not found",
      });
      return;
    }

    if (user.status !== "active") {
      res.status(403).json({
        success: false,
        message: "Your account is not active",
      });
      return;
    }

    (req as AuthRequest).user = user;

    next();
  } catch (error) {
    console.error("Authentication error:", error);

    res.status(401).json({
      success: false,
      message: "Invalid or expired token",
    });
  }
};

// Check user role
export const requireRole = (...allowedRoles: UserRole[]) => {
  return (
    req: Request,
    res: Response,
    next: NextFunction
  ): void => {
    const currentUser = (req as AuthRequest).user;

    if (!currentUser) {
      res.status(401).json({
        success: false,
        message: "Unauthorized",
      });
      return;
    }

    if (!allowedRoles.includes(currentUser.role)) {
      res.status(403).json({
        success: false,
        message: "You do not have permission",
      });
      return;
    }

    next();
  };
};
