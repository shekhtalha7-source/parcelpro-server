import { Router, Request, Response } from "express";
import { verifyAuth, AuthRequest } from "../middlewares/auth.middleware.js";

const router = Router();

// routes/user.ts — send only the safe fields, never the whole document
router.get("/me", verifyAuth, (req: Request, res: Response) => {
  const u = (req as AuthRequest).user!; // "!" = we know it exists, verifyAuth set it
  res.status(200).json({
    success: true,
    user: { id: u._id, name: u.name, email: u.email, phone: u.phone, role: u.role, status: u.status, branchId: u.branchId },
  });
});

export default router;