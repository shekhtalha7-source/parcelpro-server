import { Router, Request, Response } from "express";
import { isValidObjectId } from "mongoose";
import { z } from "zod";
import Branch from "../models/Branch.js";
import { getRates } from "../models/PricingConfig.js";
import { calculateFee } from "../utils/pricing.js";
import { sendError } from "../utils/sendError.js";

const router = Router();

const MAX_WEIGHT_KG = 50; // TODO: ask the client for the real maximum (question in the guide, section 13)

const feeSchema = z.object({
  originBranchId: z.string().refine(isValidObjectId, "invalid branch id"),
  destinationBranchId: z.string().refine(isValidObjectId, "invalid branch id"),
  weightKg: z.coerce.number().positive().max(MAX_WEIGHT_KG),
});

// POST /api/public/fee   body: { originBranchId, destinationBranchId, weightKg }
router.post("/fee", async (req: Request, res: Response) => {
  try {
    const { originBranchId, destinationBranchId, weightKg } = feeSchema.parse(req.body);

    // only ACTIVE branches can be used (same rule as booking later)
    const [origin, destination] = await Promise.all([
      Branch.findOne({ _id: originBranchId, isActive: true }).lean(),
      Branch.findOne({ _id: destinationBranchId, isActive: true }).lean(),
    ]);
    if (!origin || !destination) {
      res.status(404).json({ success: false, message: "Branch not found or inactive" });
      return;
    }

    const rates = await getRates();
    const fee = calculateFee(weightKg, origin.district, destination.district, rates);

    res.status(200).json({
      success: true,
      fee: { ...fee, currency: "BDT" },
      route: { from: origin.name, to: destination.name },
    });
  } catch (err) {
    sendError(res, err);
  }
});

export default router;