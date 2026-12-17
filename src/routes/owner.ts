import { Router } from "express";
import type { Request, Response, NextFunction } from "express";
import User from "../models/User.js";
import { verifyAuth } from "../middlewares/auth.middleware.js";
import type { AuthRequest } from "../middlewares/auth.middleware.js";

const router = Router();

// Only the owner can pass
const requireOwner = (req: Request, res: Response, next: NextFunction): void => {
  const currentUser = (req as AuthRequest).user;
  if (!currentUser?.isOwner) {
    res.status(403).json({ success: false, message: "Owner only" });
    return;
  }
  next();
};

// Every route below: 1) must be logged in  2) must be owner
router.use(verifyAuth, requireOwner);

// List all admins
router.get("/admins", async (_req, res) => {
  const admins = await User.find({ role: "admin" }).select("name email isOwner");
  res.json({ success: true, admins });
});

// Make someone an admin
router.patch("/users/:id/make-admin", async (req, res) => {
  const user = await User.findById(req.params.id);
  if (!user) {
    res.status(404).json({ success: false, message: "User not found" });
    return;
  }
  user.role = "admin";
  await user.save();
  res.json({ success: true, message: "User is now admin" });
});

// Remove admin rights
router.patch("/users/:id/remove-admin", async (req, res) => {
  const user = await User.findById(req.params.id);
  if (!user) {
    res.status(404).json({ success: false, message: "User not found" });
    return;
  }
  if (user.isOwner) {
    res.status(400).json({ success: false, message: "Cannot demote the owner" });
    return;
  }
  user.role = "customer";
  await user.save();
  res.json({ success: true, message: "Admin removed" });
});

// Transfer ownership
router.post("/transfer", async (req, res) => {
  const currentUser = (req as AuthRequest).user!;
  const newOwner = await User.findById(req.body.newOwnerId);

  if (!newOwner) {
    res.status(404).json({ success: false, message: "User not found" });
    return;
  }
  if (newOwner.id === String(currentUser._id)) {
    res.status(400).json({ success: false, message: "You are already the owner" });
    return;
  }

  newOwner.role = "admin";
  newOwner.isOwner = true;
  await newOwner.save();

  // old owner stays a normal admin
  await User.findByIdAndUpdate(currentUser._id, { isOwner: false });

  res.json({ success: true, message: "Ownership transferred" });
});

export default router;