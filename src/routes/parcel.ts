import { Router, Request, Response } from "express";
import { isValidObjectId } from "mongoose";
import { z } from "zod";
import { verifyAuth, requireRole, AuthRequest } from "../middlewares/auth.middleware.js";
import Branch from "../models/Branch.js";
import Parcel, { PARCEL_STATUSES, IParcel } from "../models/Parcel.js";
import TrackingEvent from "../models/TrackingEvent.js";
import { getRates } from "../models/PricingConfig.js";
import { calculateFee } from "../utils/pricing.js";
import { generateTrackingId } from "../utils/trackingId.js";
import { escapeRegex } from "../utils/escapeRegex.js";
import { MAX_WEIGHT_KG } from "../utils/constants.js";
import { sendError } from "../utils/sendError.js";

const router = Router();

// EVERY route in this file: logged in, and role must be "customer"
router.use(verifyAuth, requireRole("customer"));

// ---------- Input rules (zod checks the data BEFORE we touch the database) ----------

const branchId = z.string().refine(isValidObjectId, "invalid branch id");

// Bangladesh mobile: 01XXXXXXXXX (also accepts +88 / 88 in front)
const phone = z.string().trim().regex(/^(?:\+?88)?01[3-9]\d{8}$/, "invalid Bangladesh phone number");

const person = z
  .object({
    name: z.string().trim().min(2),
    phone,
    address: z.string().trim().min(5),
  })
  .strict();

const bookSchema = z
  .object({
    originBranchId: branchId,
    destinationBranchId: branchId,
    sender: person,
    receiver: person.extend({ area: z.string().trim().optional() }),
    weightKg: z.coerce.number().positive().max(MAX_WEIGHT_KG),
    description: z.string().trim().max(200).optional(),
    paymentType: z.enum(["PREPAID", "COD"]),
    codProductAmount: z.coerce.number().min(0).optional(),
  })
  .strict(); // .strict() = REJECT unknown fields (so nobody can sneak in "deliveryCharge" or "status")

// Estimated delivery date. TODO: ask the client (guide, section 13)
function estimateDelivery(sameDistrict: boolean): Date {
  const days = sameDistrict ? 2 : 5; // same district = 2 days, otherwise 5 days (maximum)
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000);
}

// ---------- POST /api/parcels  -> book a parcel ----------
router.post("/", async (req: Request, res: Response) => {
  try {
    const me = (req as AuthRequest).user!;
    const data = bookSchema.parse(req.body); // throws ZodError if something is wrong

    // 1) both branches must exist AND be active
    const [origin, destination] = await Promise.all([
      Branch.findOne({ _id: data.originBranchId, isActive: true }).lean(),
      Branch.findOne({ _id: data.destinationBranchId, isActive: true }).lean(),
    ]);
    if (!origin || !destination) {
      res.status(404).json({ success: false, message: "Branch not found or inactive" });
      return;
    }

    // 2) the SERVER calculates the fee (we never trust a price from the browser)
    const rates = await getRates();
    const fee = calculateFee(data.weightKg, origin.district, destination.district, rates);

    // 3) payment fields
    const isCod = data.paymentType === "COD";
    const codProductAmount = isCod ? data.codProductAmount ?? 0 : 0;
    const codAmountDue = isCod ? fee.total + codProductAmount : 0; // COD: charge + product amount

    const parcelData = {
      customerId: String(me._id),
      originBranchId: data.originBranchId,
      destinationBranchId: data.destinationBranchId,
      currentBranchId: data.originBranchId, // a new parcel starts at the origin branch
      sender: data.sender,
      receiver: { ...data.receiver, area: data.receiver.area ?? "" },
      weightKg: data.weightKg,
      description: data.description ?? "",
      paymentType: data.paymentType,
      deliveryCharge: fee.total,
      codProductAmount,
      codAmountDue,
      paymentStatus: isCod ? "COD_PENDING" : "UNPAID",
      status: "BOOKED",
      estimatedDeliveryDate: estimateDelivery(origin.district === destination.district),
    };

    // 4) save with a unique tracking ID. If the ID already exists (very rare), try again.
    let parcel: IParcel | null = null;
    for (let attempt = 0; attempt < 5 && !parcel; attempt++) {
      try {
        parcel = (await Parcel.create({ ...parcelData, trackingId: generateTrackingId() })) as IParcel;
      } catch (err) {
        if ((err as { code?: number }).code !== 11000) throw err; // only "duplicate" -> retry
      }
    }
    if (!parcel) throw new Error("Could not generate a unique tracking ID");

    // 5) first line of the parcel diary. If this fails, remove the parcel (no parcel without history).
    try {
      await TrackingEvent.create({
        parcelId: parcel._id,
        status: "BOOKED",
        branchId: parcel.originBranchId,
        note: `Parcel booked at ${origin.name}`,
        actorId: String(me._id),
        actorRole: me.role,
      });
    } catch (err) {
      await Parcel.deleteOne({ _id: parcel._id });
      throw err;
    }

    res.status(201).json({
      success: true,
      parcel: {
        _id: parcel._id,
        trackingId: parcel.trackingId,
        status: parcel.status,
        deliveryCharge: parcel.deliveryCharge,
        codAmountDue: parcel.codAmountDue,
        paymentStatus: parcel.paymentStatus,
        estimatedDeliveryDate: parcel.estimatedDeliveryDate,
      },
    });
  } catch (err) {
    sendError(res, err);
  }
});

// ---------- GET /api/parcels?q=&status=&page=&limit=  -> MY parcels ----------
router.get("/", async (req: Request, res: Response) => {
  try {
    const me = (req as AuthRequest).user!;

    // read ?page= and ?limit= safely (default page 1, 10 per page, max 50)
    const page = Math.max(1, parseInt(String(req.query.page ?? "1"), 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(String(req.query.limit ?? "10"), 10) || 10));

    // ownership: the filter ALWAYS has customerId = me. So I can never see someone else's parcel.
    const filter: Record<string, unknown> = { customerId: String(me._id) };

    const status = typeof req.query.status === "string" ? req.query.status : "";
    if (status && (PARCEL_STATUSES as readonly string[]).includes(status)) filter.status = status;

    const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
    if (q) {
      const pattern = new RegExp(escapeRegex(q), "i");
      filter.$or = [{ trackingId: pattern }, { "receiver.name": pattern }, { "receiver.phone": pattern }];
    }

    const [parcels, total] = await Promise.all([
      Parcel.find(filter)
        .sort({ createdAt: -1 }) // newest first
        .skip((page - 1) * limit) // skip the pages before this one
        .limit(limit)
        .select(
          "trackingId status paymentType paymentStatus deliveryCharge codAmountDue weightKg receiver.name receiver.area originBranchId destinationBranchId estimatedDeliveryDate createdAt"
        )
        .populate("originBranchId", "name district") // replace the id with the branch's name & district
        .populate("destinationBranchId", "name district")
        .lean(),
      Parcel.countDocuments(filter),
    ]);

    res.status(200).json({
      success: true,
      parcels,
      pagination: { page, limit, total, pages: Math.ceil(total / limit) },
    });
  } catch (err) {
    sendError(res, err);
  }
});

// ---------- GET /api/parcels/:id  -> one parcel + its timeline ----------
router.get("/:id", async (req: Request, res: Response) => {
  try {
    const me = (req as AuthRequest).user!;
    const id = String(req.params.id);
    if (!isValidObjectId(id)) {
      res.status(404).json({ success: false, message: "Parcel not found" });
      return;
    }

    // customerId = me: someone else's parcel gives 404 (not 403), so they can't even learn it exists
    const parcel = await Parcel.findOne({ _id: id, customerId: String(me._id) })
      .populate("originBranchId", "name district")
      .populate("destinationBranchId", "name district")
      .populate("currentBranchId", "name district")
      .lean();
    if (!parcel) {
      res.status(404).json({ success: false, message: "Parcel not found" });
      return;
    }

    const events = await TrackingEvent.find({ parcelId: id })
      .sort({ createdAt: 1 }) // oldest first = a timeline
      .select("-actorId -actorRole") // who did it is hidden from customers
      .lean();

    res.status(200).json({ success: true, parcel, events });
  } catch (err) {
    sendError(res, err);
  }
});

// ---------- POST /api/parcels/:id/cancel  -> cancel (only while BOOKED) ----------
router.post("/:id/cancel", async (req: Request, res: Response) => {
  try {
    const me = (req as AuthRequest).user!;
    const id = String(req.params.id);
    if (!isValidObjectId(id)) {
      res.status(404).json({ success: false, message: "Parcel not found" });
      return;
    }

    // ONE atomic step: "find it AND change it only if it is mine AND still BOOKED".
    // (If an operator receives it at the same moment, only one of us can win. No race condition.)
    const parcel = await Parcel.findOneAndUpdate(
      { _id: id, customerId: String(me._id), status: "BOOKED" },
      { $set: { status: "CANCELLED" } },
      { new: true }
    );

    if (!parcel) {
      const mine = await Parcel.exists({ _id: id, customerId: String(me._id) });
      if (!mine) res.status(404).json({ success: false, message: "Parcel not found" });
      else res.status(409).json({ success: false, message: "Only a BOOKED parcel can be cancelled" });
      return;
    }

    await TrackingEvent.create({
      parcelId: parcel._id,
      status: "CANCELLED",
      branchId: parcel.currentBranchId,
      note: "Cancelled by customer",
      actorId: String(me._id),
      actorRole: me.role,
    });

    res.status(200).json({ success: true, message: "Parcel cancelled", status: "CANCELLED" });
  } catch (err) {
    sendError(res, err);
  }
});

export default router;