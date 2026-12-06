import { Router, Request, Response } from "express";
import { verifyAuth, AuthRequest } from "../middlewares/auth.middleware.js";

const router = Router();

router.get("/me", verifyAuth, (req: Request, res: Response) => {
  const currentUser = (req as AuthRequest).user;
  res.status(200).json({
    success: true,
    user: currentUser,
  });
});

export default router;