import { createRemoteJWKSet, jwtVerify } from "jose";
import mongoose from "mongoose";
import User from "../models/User.js";
// Better Auth JWT configuration
const authIssuer = (process.env.AUTH_ISSUER || "http://localhost:3000").replace(/\/$/, "");
const jwksUrl = process.env.AUTH_JWKS_URL ||
    `${authIssuer}/api/auth/jwks`;
const authAudience = process.env.AUTH_AUDIENCE || authIssuer;
// Public keys used to verify JWT signatures
const JWKS = createRemoteJWKSet(new URL(jwksUrl));
// Verify authentication
export const verifyAuth = async (req, res, next) => {
    // 1. Read Authorization header
    const authHeader = req.headers.authorization;
    if (!authHeader?.startsWith("Bearer ")) {
        res.status(401).json({
            success: false,
            message: "Please log in first",
        });
        return;
    }
    const token = authHeader.slice(7);
    if (!token) {
        res.status(401).json({
            success: false,
            message: "Token is missing",
        });
        return;
    }
    // 2. Verify JWT token
    let userId;
    try {
        const { payload } = await jwtVerify(token, JWKS, {
            issuer: authIssuer,
            audience: authAudience,
        });
        if (typeof payload.sub !== "string" || !payload.sub) {
            res.status(401).json({
                success: false,
                message: "Invalid token",
            });
            return;
        }
        userId = payload.sub;
    }
    catch (error) {
        console.error("JWT verification failed:", error);
        res.status(401).json({
            success: false,
            message: "Invalid or expired token",
        });
        return;
    }
    console.log("JWT USER ID:", userId);
    // 3. Find user and check account status
    try {
        const user = await User.findOne({
            $or: [
                { id: userId },
                ...(mongoose.isValidObjectId(userId)
                    ? [{ _id: new mongoose.Types.ObjectId(userId) }]
                    : []),
            ],
        });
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
        // 4. Attach user to Express request
        req.user = user;
        // 5. Continue to next middleware
        next();
    }
    catch (error) {
        console.error("User authentication database error:", error);
        res.status(500).json({
            success: false,
            message: "Authentication service unavailable",
        });
    }
};
// Check user role
export const requireRole = (...allowedRoles) => {
    return (req, res, next) => {
        const currentUser = req.user;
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
