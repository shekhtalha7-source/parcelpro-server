import { Router, Request, Response } from "express";
import { verifyAuth } from "../middlewares/auth.middleware.js";

const router = Router();

// প্রথমে verifyAuth গার্ড চেক করবে, পাস করলে req.user পাঠিয়ে দেবে
router.get("/me", verifyAuth, (req: Request, res: Response) => {
  res.status(200).json({
    success: true,
    user: req.user,
  });
});

export default router;