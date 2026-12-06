import { createRemoteJWKSet, jwtVerify } from "jose";
import User from "../models/User.js";
// ১. Next.js Better Auth-এর পাবলিক Key ঠিকানা
const jwksUrl = process.env.AUTH_JWKS_URL || "http://localhost:3000/api/auth/jwks";
const JWKS = createRemoteJWKSet(new URL(jwksUrl));
// ২. প্রথম গার্ড: টোকেন আসল কিনা ও ইউজার Active আছে কিনা চেক করে
export const verifyAuth = async (req, res, next) => {
    try {
        // ধাপ ক: রিকোয়েস্টের Header থেকে টোকেন খুঁজে বের করা
        const authHeader = req.headers.authorization;
        if (!authHeader || !authHeader.startsWith("Bearer ")) {
            res.status(401).json({ success: false, message: "Please log in first" });
            return;
        }
        // "Bearer eyJhb..." থেকে শুধু টোকেন অংশটি নেওয়া
        const token = authHeader.split(" ")[1];
        // ধাপ খ: টোকেনটি আসল কিনা তা Better Auth-এর Public Key দিয়ে যাচাই করা
        const { payload } = await jwtVerify(token, JWKS, {
            issuer: process.env.AUTH_ISSUER || "http://localhost:3000",
        });
        const userId = payload.sub;
        if (!userId) {
            res.status(401).json({ success: false, message: "Invalid token" });
            return;
        }
        // ধাপ গ: ডাটাবেজ থেকে ইউজারকে খুঁজে আনা
        const user = await User.findById(userId);
        if (!user) {
            res.status(401).json({ success: false, message: "User not found" });
            return;
        }
        // ধাপ ঘ (Rule 7.4): Admin সাসপেন্ড করলে সাথে সাথে ব্লক!
        if (user.status !== "active") {
            res.status(403).json({
                success: false,
                message: `Access blocked. Your account is ${user.status}.`,
            });
            return;
        }
        // সব ঠিক আছে! req.user-এ ইউজারকে রেখে পরের কাজে যেতে দিলাম
        req.user = user;
        next();
    }
    catch (error) {
        console.error("Auth error:", error);
        res.status(401).json({ success: false, message: "Invalid or expired token" });
    }
};
// ৩. দ্বিতীয় গার্ড: নির্দিষ্ট পদবি (যেমন: শুধু admin) আছে কিনা চেক করে
export const requireRole = (...allowedRoles) => {
    return (req, res, next) => {
        if (!req.user) {
            res.status(401).json({ success: false, message: "Unauthorized" });
            return;
        }
        const hasPermission = allowedRoles.includes(req.user.role);
        if (!hasPermission) {
            res.status(403).json({ success: false, message: "You do not have permission" });
            return;
        }
        next();
    };
};
