import { Router, Request, Response } from "express";
import { isValidObjectId } from "mongoose";
import { z } from "zod";
import Branch from "../models/Branch.js";
import { getRates } from "../models/PricingConfig.js";
import { calculateFee } from "../utils/pricing.js";
import { sendError } from "../utils/sendError.js";
import TrackingEvent from "../models/TrackingEvent.js";
import Parcel from "../models/Parcel.js";
const MAX_WEIGHT_KG = 50; // TODO: ask the client ...


const router = Router();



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

// GET /api/public/track/PP-20261207-8F3K2Q   (no login needed)
router.get("/track/:trackingId", async (req: Request, res: Response) => {
  try {
    const trackingId = String(req.params.trackingId).trim().toUpperCase();

    // WHITELIST: .select() lists the ONLY fields we allow. sender, receiver, phone, address are NOT listed.
    const parcel = await Parcel.findOne({ trackingId })
      .select("trackingId status createdAt estimatedDeliveryDate originBranchId destinationBranchId currentBranchId")
      .populate("originBranchId", "name area district")
      .populate("destinationBranchId", "name area district")
      .populate("currentBranchId", "name area district")
      .lean();

    if (!parcel) {
      res.status(404).json({ success: false, message: "Parcel not found" });
      return;
    }

    const events = await TrackingEvent.find({ parcelId: parcel._id })
      .sort({ createdAt: 1 }) // oldest first
      .select("status note createdAt") // WHITELIST again: no actorId, no actorRole
      .lean();

    res.status(200).json({ success: true, parcel, events });
  } catch (err) {
    sendError(res, err);
  }
});

export default router;