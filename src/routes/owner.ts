import { Router } from "express";
import User from "../models/User.js";
// import your existing login-check middleware here (name may differ)
// import { auth } from "../middleware/auth";

const router = Router();

const requireOwner = (req: any, res: any, next: any) => {
  if (!req.user?.isOwner) {
    return res.status(403).json({ message: "Owner only" });
  }
  next();
};

router.patch("/users/:id/make-admin", /* auth, */ requireOwner, async (req, res) => {
  const user = await User.findById(req.params.id);
  if (!user) return res.status(404).json({ message: "User not found" });
  user.role = "admin";
  await user.save();
  res.json({ message: "User is now admin" });
});

router.patch("/users/:id/remove-admin", /* auth, */ requireOwner, async (req, res) => {
  const user = await User.findById(req.params.id);
  if (!user) return res.status(404).json({ message: "User not found" });
  if (user.isOwner) return res.status(400).json({ message: "Cannot demote owner" });
  user.role = "customer";
  await user.save();
  res.json({ message: "Admin removed" });
});

router.post("/transfer", /* auth, */ requireOwner, async (req: any, res) => {
  const newOwner = await User.findById(req.body.newOwnerId);
  if (!newOwner) return res.status(404).json({ message: "User not found" });

  newOwner.role = "admin";
  newOwner.isOwner = true;
  await newOwner.save();

  await User.updateOne({ _id: req.user._id }, { isOwner: false });
  res.json({ message: "Ownership transferred" });
});

export default router;