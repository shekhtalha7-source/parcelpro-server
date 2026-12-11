import { Router, Request, Response } from "express";
import { isValidObjectId } from "mongoose";
import { verifyAuth, requireRole, AuthRequest } from "../middlewares/auth.middleware.js";
import Parcel from "../models/Parcel.js";
import TrackingEvent from "../models/TrackingEvent.js";
import { sendError } from "../utils/sendError.js";

const router = Router();

// EVERY route in this file: logged in, and role must be "operator"
router.use(verifyAuth, requireRole("operator"));

// statuses where the parcel is physically inside a branch
const AT_BRANCH = ["RECEIVED_AT_ORIGIN", "RECEIVED_AT_DESTINATION", "FAILED"];

// My branch id as text. If the admin forgot to assign a branch, we get null.
function myBranch(req: Request): string | null {
  const me = (req as AuthRequest).user!;
  return me.branchId ? String(me.branchId) : null;
}

const NO_BRANCH = { success: false, message: "No branch is assigned to you" };

// ---------- GET /api/operator/dashboard  -> 4 numbers ----------
router.get("/dashboard", async (req: Request, res: Response) => {
  try {
    const b = myBranch(req);
    if (!b) {
      res.status(403).json(NO_BRANCH);
      return;
    }

    const [booked, atBranch, incoming, outForDelivery] = await Promise.all([
      Parcel.countDocuments({ originBranchId: b, status: "BOOKED" }),
      Parcel.countDocuments({ currentBranchId: b, status: { $in: AT_BRANCH } }),
      Parcel.countDocuments({ destinationBranchId: b, status: "IN_TRANSIT" }),
      Parcel.countDocuments({ destinationBranchId: b, status: "OUT_FOR_DELIVERY" }),
    ]);

    res.status(200).json({ success: true, counters: { booked, atBranch, incoming, outForDelivery } });
  } catch (err) {
    sendError(res, err);
  }
});

// ---------- GET /api/operator/parcels?view=booked|at-branch|incoming|destined ----------
router.get("/parcels", async (req: Request, res: Response) => {
  try {
    const b = myBranch(req);
    if (!b) {
      res.status(403).json(NO_BRANCH);
      return;
    }

    const view = typeof req.query.view === "string" ? req.query.view : "at-branch";

    // every filter below contains MY branch id. That is the isolation.
    let filter: Record<string, unknown>;
    if (view === "booked") {
      filter = { originBranchId: b, status: "BOOKED" };
    } else if (view === "incoming") {
      filter = { destinationBranchId: b, status: "IN_TRANSIT" };
    } else if (view === "destined") {
      filter = { destinationBranchId: b, status: { $nin: ["DELIVERED", "CANCELLED"] } };
    } else {
      filter = { currentBranchId: b, status: { $in: AT_BRANCH } };
    }

    const parcels = await Parcel.find(filter)
      .sort({ createdAt: -1 })
      .limit(50)
      .select("trackingId status paymentType paymentStatus codAmountDue weightKg receiver originBranchId destinationBranchId createdAt")
      .populate("originBranchId", "name district")
      .populate("destinationBranchId", "name district")
      .lean();

    res.status(200).json({ success: true, parcels });
  } catch (err) {
    sendError(res, err);
  }
});

// ---------- GET /api/operator/parcels/:id  -> one parcel + its timeline ----------
router.get("/parcels/:id", async (req: Request, res: Response) => {
  try {
    const b = myBranch(req);
    if (!b) {
      res.status(403).json(NO_BRANCH);
      return;
    }

    const id = String(req.params.id);
    if (!isValidObjectId(id)) {
      res.status(404).json({ success: false, message: "Parcel not found" });
      return;
    }

    // the parcel must touch MY branch (origin, destination or current), else 404
    const parcel = await Parcel.findOne({
      _id: id,
      $or: [{ originBranchId: b }, { destinationBranchId: b }, { currentBranchId: b }],
    })
      .populate("originBranchId", "name district")
      .populate("destinationBranchId", "name district")
      .populate("currentBranchId", "name district")
      .lean();

    if (!parcel) {
      res.status(404).json({ success: false, message: "Parcel not found" });
      return;
    }

    const events = await TrackingEvent.find({ parcelId: id }).sort({ createdAt: 1 }).lean();

    res.status(200).json({ success: true, parcel, events });
  } catch (err) {
    sendError(res, err);
  }
});

export default router;