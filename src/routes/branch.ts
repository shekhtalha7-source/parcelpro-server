import { Router, Request, Response } from "express";
import Branch from "../models/Branch.js";
import { sendError } from "../utils/sendError.js";

const router = Router();

// make user text safe inside a search pattern (so "." or "*" are treated as normal letters)
const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// GET /api/branches?q=dhaka  -> only ACTIVE branches, searchable by name, code, area or district
router.get("/", async (req: Request, res: Response) => {
  try {
    const q = typeof req.query.q === "string" ? req.query.q.trim() : ""; // read ?q= safely
    const filter: Record<string, unknown> = { isActive: true }; // visitors see only active branches
    if (q) {
      const pattern = new RegExp(escapeRegex(q), "i"); // "i" = ignore capital/small letters
      filter.$or = [{ name: pattern }, { code: pattern }, { area: pattern }, { district: pattern }]; // match ANY of these
    }
    const branches = await Branch.find(filter)
      .sort({ district: 1, name: 1 }) // A-Z by district, then name
      .select("code name division district area address lat lng") // send only public fields
      .lean(); // plain objects (faster)
    res.status(200).json({ success: true, branches });
  } catch (err) {
    sendError(res, err);
  }
});

export default router;