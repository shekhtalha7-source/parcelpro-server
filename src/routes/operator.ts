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

// ---------- GET /api/operator/parcels ----------

router.get("/parcels", async (req: Request, res: Response) => {
  try {
    const b = myBranch(req);

    if (!b) {
      res.status(403).json(NO_BRANCH);
      return;
    }

    // 1. Read query parameters
    const view =
      typeof req.query.view === "string"
        ? req.query.view
        : "at-branch";

    const q =
      typeof req.query.q === "string"
        ? req.query.q.trim().slice(0, 100)
        : "";

    const requestedStatus =
      typeof req.query.status === "string"
        ? req.query.status
        : "";

    // 2. Pagination values
    const pageNumber = Number(req.query.page) || 1;
    const limitNumber = Number(req.query.limit) || 10;

    const page = Math.max(1, Math.floor(pageNumber));
    const limit = Math.min(50, Math.max(1, Math.floor(limitNumber)));

    const skip = (page - 1) * limit;

    // 3. Allowed parcel statuses
    const STATUSES = [
      "BOOKED",
      "RECEIVED_AT_ORIGIN",
      "IN_TRANSIT",
      "RECEIVED_AT_DESTINATION",
      "OUT_FOR_DELIVERY",
      "DELIVERED",
      "FAILED",
      "CANCELLED",
    ];

    if (requestedStatus && !STATUSES.includes(requestedStatus)) {
      res.status(400).json({
        success: false,
        message: "Invalid parcel status",
      });
      return;
    }

    // 4. Branch-based filter
    let filter: Record<string, any>;

    if (view === "booked") {
      filter = {
        originBranchId: b,
        status: "BOOKED",
      };
    } else if (view === "incoming") {
      filter = {
        destinationBranchId: b,
        status: "IN_TRANSIT",
      };
    } else if (view === "destined") {
      filter = {
        destinationBranchId: b,
        status: { $nin: ["DELIVERED", "CANCELLED"] },
      };
    } else if (view === "out-for-delivery") {
      filter = {
        destinationBranchId: b,
        status: "OUT_FOR_DELIVERY",
      };
    } else if (view === "at-branch") {
      filter = {
        currentBranchId: b,
        status: { $in: AT_BRANCH },
      };
    } else {
      res.status(400).json({
        success: false,
        message: "Invalid parcel view",
      });
      return;
    }

    // 5. Additional status filter
    if (requestedStatus) {
      if (view === "booked" && requestedStatus !== "BOOKED") {
        filter.status = { $in: [] };
      } else if (
        view === "incoming" &&
        requestedStatus !== "IN_TRANSIT"
      ) {
        filter.status = { $in: [] };
      } else if (
        view === "out-for-delivery" &&
        requestedStatus !== "OUT_FOR_DELIVERY"
      ) {
        filter.status = { $in: [] };
      } else if (view === "at-branch") {
        if (!AT_BRANCH.includes(requestedStatus)) {
          filter.status = { $in: [] };
        } else {
          filter.status = requestedStatus;
        }
      } else if (view === "destined") {
        filter.status = requestedStatus;
      } else {
        filter.status = requestedStatus;
      }
    }

    // 6. Search tracking ID, sender, receiver and phone
    if (q) {
      const safeQuery = q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const searchRegex = new RegExp(safeQuery, "i");

      filter.$or = [
        { trackingId: searchRegex },
        { "sender.name": searchRegex },
        { "receiver.name": searchRegex },
        { "receiver.phone": searchRegex },
      ];
    }

    // 7. Get total matching parcels
    const total = await Parcel.countDocuments(filter);

    // 8. Get current page parcels
    const parcels = await Parcel.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .select(
        "trackingId status paymentType paymentStatus codAmountDue weightKg deliveryCharge sender receiver originBranchId destinationBranchId createdAt"
      )
      .populate("originBranchId", "name district")
      .populate("destinationBranchId", "name district")
      .lean();

    // 9. Send response
    res.status(200).json({
      success: true,
      parcels,
      pagination: {
        page,
        limit,
        total,
        pages: Math.ceil(total / limit),
      },
    });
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


// Dispatch parcel from origin branch
router.post(
  "/parcels/:id/dispatch",
  async (req: Request, res: Response) => {
    try {
      const branchId = myBranch(req);

      if (!branchId) {
        res.status(403).json(NO_BRANCH);
        return;
      }

      const id = String(req.params.id);

      if (!isValidObjectId(id)) {
        res.status(404).json({
          success: false,
          message: "Parcel not found",
        });
        return;
      }

      // Find a parcel received at this operator's branch
      const parcel = await Parcel.findOne({
        _id: id,
        originBranchId: branchId,
        currentBranchId: branchId,
        status: "RECEIVED_AT_ORIGIN",
      });

      if (!parcel) {
        res.status(400).json({
          success: false,
          message: "This parcel cannot be dispatched",
        });
        return;
      }

      // Change parcel status
      parcel.status = "IN_TRANSIT";

      await parcel.save();

      // Save tracking history
      await TrackingEvent.create({
        parcelId: parcel._id,
        status: "IN_TRANSIT",
        branchId,
        note: "Parcel dispatched from origin branch",
        actorRole: "operator",
      });

      res.status(200).json({
        success: true,
        message: "Parcel dispatched successfully",
        parcel,
      });
    } catch (error) {
      sendError(res, error);
    }
  }
);


router.post(
  "/parcels/:id/receive",
  async (req: Request, res: Response) => {
    try {
      const branchId = myBranch(req);

      if (!branchId) {
        res.status(403).json(NO_BRANCH);
        return;
      }

      const id = String(req.params.id);

      if (!isValidObjectId(id)) {
        res.status(404).json({
          success: false,
          message: "Parcel not found",
        });
        return;
      }

      // Find a parcel that can be received at this branch
      const parcel = await Parcel.findOne({
        _id: id,
        $or: [
          {
            originBranchId: branchId,
            status: "BOOKED",
          },
          {
            destinationBranchId: branchId,
            status: "IN_TRANSIT",
          },
        ],
      });

      if (!parcel) {
        res.status(400).json({
          success: false,
          message: "This parcel cannot be received at your branch",
        });
        return;
      }

      // Decide the next status
      const nextStatus =
        parcel.status === "BOOKED"
          ? "RECEIVED_AT_ORIGIN"
          : "RECEIVED_AT_DESTINATION";

      // Update parcel
      parcel.status = nextStatus;
      parcel.currentBranchId = branchId;

      await parcel.save();

      // Add a new tracking history record
      await TrackingEvent.create({
        parcelId: parcel._id,
        status: nextStatus,
        branchId,
        note:
          nextStatus === "RECEIVED_AT_ORIGIN"
            ? "Parcel received at origin branch"
            : "Parcel received at destination branch",
        actorRole: "operator",
      });

      res.status(200).json({
        success: true,
        message: "Parcel received successfully",
        parcel,
      });
    } catch (error) {
      sendError(res, error);
    }
  }
);

// Mark parcel as Out for Delivery
router.post(
  "/parcels/:id/out-for-delivery",
  async (req: Request, res: Response) => {
    try {
      const branchId = myBranch(req);

      if (!branchId) {
        res.status(403).json(NO_BRANCH);
        return;
      }

      const id = String(req.params.id);

      if (!isValidObjectId(id)) {
        res.status(404).json({
          success: false,
          message: "Parcel not found",
        });
        return;
      }

      // Find parcel received at this destination branch
      const parcel = await Parcel.findOne({
        _id: id,
        destinationBranchId: branchId,
        currentBranchId: branchId,
        status: "RECEIVED_AT_DESTINATION",
      });

      if (!parcel) {
        res.status(400).json({
          success: false,
          message: "This parcel is not ready for delivery",
        });
        return;
      }

      // Change parcel status
      parcel.status = "OUT_FOR_DELIVERY";

      await parcel.save();

      // Add tracking history
      await TrackingEvent.create({
        parcelId: parcel._id,
        status: "OUT_FOR_DELIVERY",
        branchId,
        note: "Parcel is out for delivery",
        actorRole: "operator",
      });

      res.status(200).json({
        success: true,
        message: "Parcel is out for delivery",
        parcel,
      });
    } catch (error) {
      sendError(res, error);
    }
  }
);


// Deliver parcel
router.post(
  "/parcels/:id/deliver",
  async (req: Request, res: Response) => {
    try {
      const branchId = myBranch(req);

      if (!branchId) {
        res.status(403).json(NO_BRANCH);
        return;
      }

      const id = String(req.params.id);

      if (!isValidObjectId(id)) {
        res.status(404).json({
          success: false,
          message: "Parcel not found",
        });
        return;
      }

      // Find parcel assigned to this destination branch
      const parcel = await Parcel.findOne({
        _id: id,
        destinationBranchId: branchId,
        currentBranchId: branchId,
        status: "OUT_FOR_DELIVERY",
      });

      if (!parcel) {
        res.status(400).json({
          success: false,
          message: "This parcel is not ready for delivery",
        });
        return;
      }

      // PREPAID payment must already be completed
      if (
        parcel.paymentType === "PREPAID" &&
        parcel.paymentStatus !== "PAID"
      ) {
        res.status(400).json({
          success: false,
          message: "Prepaid payment has not been completed",
        });
        return;
      }

      // COD payment must be collected during delivery
      if (parcel.paymentType === "COD") {
        if (parcel.paymentStatus !== "COD_PENDING") {
          res.status(400).json({
            success: false,
            message: "COD payment is not pending",
          });
          return;
        }

        // Record the full COD amount due as collected
        parcel.codCollectedAmount = parcel.codAmountDue;
        parcel.codCollectedAt = new Date();

        // Store the logged-in operator's ID.
        // This assumes AuthRequest.user has an "id" field.
        parcel.codCollectedBy = String(
          (req as AuthRequest).user!._id
        );

        parcel.paymentStatus = "COD_COLLECTED";
      }

      // Mark parcel as delivered
      parcel.status = "DELIVERED";

      await parcel.save();

      // Add delivery history
      await TrackingEvent.create({
        parcelId: parcel._id,
        status: "DELIVERED",
        branchId,
        note:
          parcel.paymentType === "COD"
            ? "Parcel delivered and COD payment collected"
            : "Parcel delivered successfully",
        actorRole: "operator",
      });

      res.status(200).json({
        success: true,
        message: "Parcel delivered successfully",
        parcel,
      });
    } catch (error) {
      sendError(res, error);
    }
  }
);

// Deliver parcel
router.post(
  "/parcels/:id/deliver",
  async (req: Request, res: Response) => {
    try {
      const branchId = myBranch(req);

      if (!branchId) {
        res.status(403).json(NO_BRANCH);
        return;
      }

      const id = String(req.params.id);

      if (!isValidObjectId(id)) {
        res.status(404).json({
          success: false,
          message: "Parcel not found",
        });
        return;
      }

      // Find parcel assigned to this destination branch
      const parcel = await Parcel.findOne({
        _id: id,
        destinationBranchId: branchId,
        currentBranchId: branchId,
        status: "OUT_FOR_DELIVERY",
      });

      if (!parcel) {
        res.status(400).json({
          success: false,
          message: "This parcel is not ready for delivery",
        });
        return;
      }

      // PREPAID payment must already be completed
      if (
        parcel.paymentType === "PREPAID" &&
        parcel.paymentStatus !== "PAID"
      ) {
        res.status(400).json({
          success: false,
          message: "Prepaid payment has not been completed",
        });
        return;
      }

      // COD payment must be collected during delivery
      if (parcel.paymentType === "COD") {
        if (parcel.paymentStatus !== "COD_PENDING") {
          res.status(400).json({
            success: false,
            message: "COD payment is not pending",
          });
          return;
        }

        // Record the full COD amount due as collected
        parcel.codCollectedAmount = parcel.codAmountDue;
        parcel.codCollectedAt = new Date();

        // Store the logged-in operator's ID.
        // This assumes AuthRequest.user has an "id" field.
        parcel.codCollectedBy = String(
          (req as AuthRequest).user!._id
        );

        parcel.paymentStatus = "COD_COLLECTED";
      }

      // Mark parcel as delivered
      parcel.status = "DELIVERED";

      await parcel.save();

      // Add delivery history
      await TrackingEvent.create({
        parcelId: parcel._id,
        status: "DELIVERED",
        branchId,
        note:
          parcel.paymentType === "COD"
            ? "Parcel delivered and COD payment collected"
            : "Parcel delivered successfully",
        actorRole: "operator",
      });

      res.status(200).json({
        success: true,
        message: "Parcel delivered successfully",
        parcel,
      });
    } catch (error) {
      sendError(res, error);
    }
  }
);

router.post(
  "/parcels/:id/fail",
  async (req: Request, res: Response) => {
    try {
      const branchId = myBranch(req);

      if (!branchId) {
        res.status(403).json(NO_BRANCH);
        return;
      }

      const id = String(req.params.id);

      if (!isValidObjectId(id)) {
        res.status(404).json({
          success: false,
          message: "Parcel not found",
        });
        return;
      }

      // Get failure reason from frontend
      const reason =
        typeof req.body.reason === "string"
          ? req.body.reason.trim()
          : "";

      if (reason.length < 3 || reason.length > 300) {
        res.status(400).json({
          success: false,
          message: "Reason must be between 3 and 300 characters",
        });
        return;
      }

      // Find parcel currently out for delivery
      const parcel = await Parcel.findOne({
        _id: id,
        destinationBranchId: branchId,
        currentBranchId: branchId,
        status: "OUT_FOR_DELIVERY",
      });

      if (!parcel) {
        res.status(400).json({
          success: false,
          message: "This parcel cannot be marked as failed",
        });
        return;
      }

      // Update failure information
      parcel.status = "FAILED";
      parcel.failedReason = reason;
      parcel.attemptCount += 1;

      await parcel.save();

      // Save tracking history
      await TrackingEvent.create({
        parcelId: parcel._id,
        status: "FAILED",
        branchId,
        note: reason,
        actorRole: "operator",
      });

      res.status(200).json({
        success: true,
        message: "Delivery marked as failed",
        parcel,
      });
    } catch (error) {
      sendError(res, error);
    }
  }
);

router.post(
  "/parcels/:id/retry",
  async (req: Request, res: Response) => {
    try {
      const branchId = myBranch(req);

      if (!branchId) {
        res.status(403).json(NO_BRANCH);
        return;
      }

      const id = String(req.params.id);

      if (!isValidObjectId(id)) {
        res.status(404).json({
          success: false,
          message: "Parcel not found",
        });
        return;
      }

      // Find failed parcel at this destination branch
      const parcel = await Parcel.findOne({
        _id: id,
        destinationBranchId: branchId,
        currentBranchId: branchId,
        status: "FAILED",
      });

      if (!parcel) {
        res.status(400).json({
          success: false,
          message: "This parcel cannot be retried at your branch",
        });
        return;
      }

      // Start delivery again
      parcel.status = "OUT_FOR_DELIVERY";

      // Clear the previous failure reason
      parcel.failedReason = undefined;

      await parcel.save();

      // Add a new tracking event
      await TrackingEvent.create({
        parcelId: parcel._id,
        status: "OUT_FOR_DELIVERY",
        branchId,
        note: "Delivery retry started",
        actorRole: "operator",
      });

      res.status(200).json({
        success: true,
        message: "Parcel is ready for delivery again",
        parcel,
      });
    } catch (error) {
      sendError(res, error);
    }
  }
);




export default router;