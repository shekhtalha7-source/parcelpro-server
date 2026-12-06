import { Router, Request, Response } from "express";
import { isValidObjectId } from "mongoose";
import { z } from "zod";
import { verifyAuth, requireRole } from "../middlewares/auth.middleware.js";
import Branch from "../models/Branch.js";
import { sendError } from "../utils/sendError.js";

const router = Router();

// EVERY route in this file: first logged in (verifyAuth), then must be "admin" (requireRole)
router.use(verifyAuth, requireRole("admin"));

// What a valid branch looks like. zod checks the data before we touch the database.
const branchSchema = z.object({
  code: z.string().min(2), name: z.string().min(2), division: z.string().min(2), district: z.string().min(2),
  area: z.string().optional(), address: z.string().optional(),
  lat: z.coerce.number().optional(), lng: z.coerce.number().optional(), // coerce = "23.7" text becomes number
  isActive: z.boolean().optional(),
});

// GET /api/admin/branches -> ALL branches (active and inactive)
router.get("/branches", async (_req: Request, res: Response) => {
  try {
    res.status(200).json({ success: true, branches: await Branch.find().sort({ district: 1, name: 1 }).lean() });
  } catch (err) { sendError(res, err); }
});

// POST /api/admin/branches -> add a branch
router.post("/branches", async (req: Request, res: Response) => {
  try {
    const data = branchSchema.parse(req.body); // throws ZodError if something is wrong
    const branch = await Branch.create(data); // duplicate code -> MongoDB error 11000 -> 409
    res.status(201).json({ success: true, branch }); // 201 = created
  } catch (err) { sendError(res, err); }
});

// PATCH /api/admin/branches/:id -> edit, or switch active/inactive
router.patch("/branches/:id", async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id);
    if (!isValidObjectId(id)) { res.status(404).json({ success: false, message: "Branch not found" }); return; }
    const data = branchSchema.partial().parse(req.body); // partial = every field optional (send only what changed)
    const branch = await Branch.findByIdAndUpdate(id, data, { new: true, runValidators: true }); // new:true = return the updated one
    if (!branch) { res.status(404).json({ success: false, message: "Branch not found" }); return; }
    res.status(200).json({ success: true, branch });
  } catch (err) { sendError(res, err); }
});

export default router;