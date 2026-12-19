
import { Router, Request, Response } from "express";
import { z } from "zod";
import mongoose, { isValidObjectId } from "mongoose";
import TrackingEvent from "../models/TrackingEvent.js";
import {
  verifyAuth,
  requireRole,
  AuthRequest,
} from "../middlewares/auth.middleware.js";

import Parcel, { PARCEL_STATUSES } from "../models/Parcel.js";
import { escapeRegex } from "../utils/escapeRegex.js";
import { sendError } from "../utils/sendError.js";

const router = Router();



// POST /api/operator/parcels/:id/receive
// Operator receives a parcel at their assigned branch.

router.post(
  "/:id/receive",
  verifyAuth,
  requireRole("operator"),
  async (req: Request, res: Response) => {
    const session = await mongoose.startSession();

    try {
      const me = (req as AuthRequest).user!;
      const parcelId = String(req.params.id);
      const branchId = me.branchId;

      // Validate parcel ID
      if (!isValidObjectId(parcelId)) {
        res.status(404).json({
          success: false,
          message: "Parcel not found",
        });
        return;
      }

      // Validate operator's assigned branch
      if (!branchId || !isValidObjectId(branchId)) {
        res.status(403).json({
          success: false,
          message: "No valid branch assigned to this operator",
        });
        return;
      }

      let responseStatus = 500;
      let responseBody: Record<string, unknown> = {
        success: false,
        message: "Parcel receive failed",
      };

      await session.withTransaction(async () => {
        const parcel = await Parcel.findById(parcelId).session(session);

        if (!parcel) {
          responseStatus = 404;
          responseBody = {
            success: false,
            message: "Parcel not found",
          };
          return;
        }

        const isOriginBranch =
          parcel.originBranchId.toString() === branchId;

        const isDestinationBranch =
          parcel.destinationBranchId.toString() === branchId;

        let nextStatus: "RECEIVED_AT_ORIGIN" | "RECEIVED_AT_DESTINATION";

        // First receive at origin branch
        if (parcel.status === "BOOKED" && isOriginBranch) {
          nextStatus = "RECEIVED_AT_ORIGIN";
        }
        // Receive after transit at destination branch
        else if (parcel.status === "IN_TRANSIT" && isDestinationBranch) {
          nextStatus = "RECEIVED_AT_DESTINATION";
        } else {
          responseStatus = 409;
          responseBody = {
            success: false,
            message: "Parcel cannot be received at this branch in its current status",
          };
          return;
        }

        const updatedParcel = await Parcel.findOneAndUpdate(
          {
            _id: parcelId,
            status: parcel.status,
          },
          {
            $set: {
              status: nextStatus,
              currentBranchId: new mongoose.Types.ObjectId(branchId),
            },
          },
          {
            new: true,
            runValidators: true,
            session,
          }
        );

        if (!updatedParcel) {
          responseStatus = 409;
          responseBody = {
            success: false,
            message: "Parcel was modified. Please try again.",
          };
          return;
        }

        // Save tracking history in the same transaction
        await TrackingEvent.create(
          [
            {
              parcelId: updatedParcel._id,
              status: nextStatus,
              branchId: new mongoose.Types.ObjectId(branchId),
              note: `Parcel received at branch`,
              actorId: String(me._id),
              actorRole: me.role,
            },
          ],
          { session }
        );

        responseStatus = 200;
        responseBody = {
          success: true,
          message: "Parcel received successfully",
          parcel: {
            _id: updatedParcel._id,
            trackingId: updatedParcel.trackingId,
            status: updatedParcel.status,
            currentBranchId: updatedParcel.currentBranchId,
          },
        };
      });

      res.status(responseStatus).json(responseBody);
    } catch (err) {
      sendError(res, err);
    } finally {
      await session.endSession();
    }
  }
);


// POST /api/operator/parcels/:id/dispatch
// Send parcel from origin branch to destination branch.

router.post(
  "/:id/dispatch",
  verifyAuth,
  requireRole("operator"),
  async (req: Request, res: Response) => {
    let session: mongoose.ClientSession | undefined;

    try {
      const me = (req as AuthRequest).user!;
      const parcelId = String(req.params.id);
      const branchId = me.branchId;

      // Validate parcel ID
      if (!isValidObjectId(parcelId)) {
        res.status(404).json({
          success: false,
          message: "Parcel not found",
        });
        return;
      }

      // Validate assigned branch
      if (!branchId || !isValidObjectId(branchId)) {
        res.status(403).json({
          success: false,
          message: "No valid branch assigned",
        });
        return;
      }

      session = await mongoose.startSession();

      let responseStatus = 500;
      let responseBody: Record<string, unknown> = {
        success: false,
        message: "Parcel dispatch failed",
      };

      await session.withTransaction(async () => {
        const parcel = await Parcel.findById(parcelId).session(session!);

        if (!parcel) {
          responseStatus = 404;
          responseBody = {
            success: false,
            message: "Parcel not found",
          };
          return;
        }

        // Only the origin branch can dispatch this parcel.
        const isOriginBranch =
          parcel.originBranchId.toString() === branchId;

        const isCurrentBranch =
          parcel.currentBranchId.toString() === branchId;

        if (
          parcel.status !== "RECEIVED_AT_ORIGIN" ||
          !isOriginBranch ||
          !isCurrentBranch
        ) {
          responseStatus = 409;
          responseBody = {
            success: false,
            message: "Parcel is not ready for dispatch from this branch",
          };
          return;
        }

        // Update parcel status atomically
        const updatedParcel = await Parcel.findOneAndUpdate(
          {
            _id: parcelId,
            status: "RECEIVED_AT_ORIGIN",
            currentBranchId: branchId,
          },
          {
            $set: {
              status: "IN_TRANSIT",
            },
          },
          {
            new: true,
            runValidators: true,
            session,
          }
        );

        if (!updatedParcel) {
          responseStatus = 409;
          responseBody = {
            success: false,
            message: "Parcel was modified. Please try again.",
          };
          return;
        }

        // Create tracking history
        await TrackingEvent.create(
          [
            {
              parcelId: updatedParcel._id,
              status: "IN_TRANSIT",
              branchId: updatedParcel.currentBranchId,
              note: "Parcel dispatched from origin branch",
              actorId: String(me._id),
              actorRole: me.role,
            },
          ],
          { session }
        );

        responseStatus = 200;
        responseBody = {
          success: true,
          message: "Parcel dispatched successfully",
          parcel: {
            _id: updatedParcel._id,
            trackingId: updatedParcel.trackingId,
            status: updatedParcel.status,
          },
        };
      });

      res.status(responseStatus).json(responseBody);
    } catch (err) {
      sendError(res, err);
    } finally {
      if (session) {
        await session.endSession();
      }
    }
  }
);


 // POST /api/operator/parcels/:id/out-for-delivery

router.post(
  "/:id/out-for-delivery",
  verifyAuth,
  requireRole("operator"),
  async (req: Request, res: Response) => {
    let session: mongoose.ClientSession | undefined;

    try {
      const me = (req as AuthRequest).user!;
      const parcelId = String(req.params.id);
      const branchId = me.branchId;

      // Validate parcel ID
      if (!isValidObjectId(parcelId)) {
        res.status(404).json({
          success: false,
          message: "Parcel not found",
        });
        return;
      }

      // Validate operator branch
      if (!branchId || !isValidObjectId(branchId)) {
        res.status(403).json({
          success: false,
          message: "No valid branch assigned",
        });
        return;
      }

      session = await mongoose.startSession();

      let responseStatus = 500;
      let responseBody: Record<string, unknown> = {
        success: false,
        message: "Could not mark parcel out for delivery",
      };

      await session.withTransaction(async () => {
        const parcel = await Parcel.findById(parcelId).session(session!);

        if (!parcel) {
          responseStatus = 404;
          responseBody = {
            success: false,
            message: "Parcel not found",
          };
          return;
        }

        // Only destination branch can send parcel for delivery
        const isDestinationBranch =
          parcel.destinationBranchId.toString() === branchId;

        const isCurrentBranch =
          parcel.currentBranchId.toString() === branchId;

        if (
          parcel.status !== "RECEIVED_AT_DESTINATION" ||
          !isDestinationBranch ||
          !isCurrentBranch
        ) {
          responseStatus = 409;
          responseBody = {
            success: false,
            message: "Parcel is not ready for delivery at this branch",
          };
          return;
        }

        // Update parcel status
        const updatedParcel = await Parcel.findOneAndUpdate(
          {
            _id: parcelId,
            status: "RECEIVED_AT_DESTINATION",
            currentBranchId: branchId,
          },
          {
            $set: {
              status: "OUT_FOR_DELIVERY",
            },
          },
          {
            new: true,
            runValidators: true,
            session,
          }
        );

        if (!updatedParcel) {
          responseStatus = 409;
          responseBody = {
            success: false,
            message: "Parcel was modified. Please try again.",
          };
          return;
        }

        // Save tracking event
        await TrackingEvent.create(
          [
            {
              parcelId: updatedParcel._id,
              status: "OUT_FOR_DELIVERY",
              branchId: updatedParcel.currentBranchId,
              note: "Parcel is out for delivery",
              actorId: String(me._id),
              actorRole: me.role,
            },
          ],
          { session }
        );

        responseStatus = 200;
        responseBody = {
          success: true,
          message: "Parcel is now out for delivery",
          parcel: {
            _id: updatedParcel._id,
            trackingId: updatedParcel.trackingId,
            status: updatedParcel.status,
          },
        };
      });

      res.status(responseStatus).json(responseBody);
    } catch (err) {
      sendError(res, err);
    } finally {
      if (session) {
        await session.endSession();
      }
    }
  }
);


 // POST /api/operator/parcels/:id/deliver

router.post(
  "/:id/deliver",
  verifyAuth,
  requireRole("operator"),
  async (req: Request, res: Response) => {
    let session: mongoose.ClientSession | undefined;

    try {
      const me = (req as AuthRequest).user!;
      const parcelId = String(req.params.id);
      const branchId = me.branchId;

      if (!isValidObjectId(parcelId)) {
        res.status(404).json({
          success: false,
          message: "Parcel not found",
        });
        return;
      }

      if (!branchId || !isValidObjectId(branchId)) {
        res.status(403).json({
          success: false,
          message: "No valid branch assigned",
        });
        return;
      }

      session = await mongoose.startSession();

      let responseStatus = 500;
      let responseBody: Record<string, unknown> = {
        success: false,
        message: "Delivery confirmation failed",
      };

      await session.withTransaction(async () => {
        const parcel = await Parcel.findById(parcelId).session(session!);

        if (!parcel) {
          responseStatus = 404;
          responseBody = {
            success: false,
            message: "Parcel not found",
          };
          return;
        }

        const isDestinationBranch =
          parcel.destinationBranchId.toString() === branchId;

        const isCurrentBranch =
          parcel.currentBranchId.toString() === branchId;

        if (
          parcel.status !== "OUT_FOR_DELIVERY" ||
          !isDestinationBranch ||
          !isCurrentBranch
        ) {
          responseStatus = 409;
          responseBody = {
            success: false,
            message: "Parcel is not ready for delivery",
          };
          return;
        }

        // Prepaid parcels must be paid before delivery.
        if (
          parcel.paymentType === "PREPAID" &&
          parcel.paymentStatus !== "PAID"
        ) {
          responseStatus = 409;
          responseBody = {
            success: false,
            message: "Prepaid parcel payment is not completed",
          };
          return;
        }

        const isCod = parcel.paymentType === "COD";

        const updateData: Record<string, unknown> = {
          status: "DELIVERED",
        };

        if (isCod) {
          updateData.paymentStatus = "COD_COLLECTED";
          updateData.codCollectedAmount = parcel.codAmountDue;
          updateData.codCollectedAt = new Date();
          updateData.codCollectedBy = String(me._id);
        }

        const updatedParcel = await Parcel.findOneAndUpdate(
          {
            _id: parcelId,
            status: "OUT_FOR_DELIVERY",
            currentBranchId: branchId,
          },
          {
            $set: updateData,
          },
          {
            new: true,
            runValidators: true,
            session,
          }
        );

        if (!updatedParcel) {
          responseStatus = 409;
          responseBody = {
            success: false,
            message: "Parcel was modified. Please try again.",
          };
          return;
        }

        await TrackingEvent.create(
          [
            {
              parcelId: updatedParcel._id,
              status: "DELIVERED",
              branchId: updatedParcel.currentBranchId,
              note: isCod
                ? `Delivered. COD collected: ${updatedParcel.codCollectedAmount}`
                : "Parcel successfully delivered",
              actorId: String(me._id),
              actorRole: me.role,
            },
          ],
          { session }
        );

        responseStatus = 200;
        responseBody = {
          success: true,
          message: "Parcel delivered successfully",
          parcel: {
            _id: updatedParcel._id,
            trackingId: updatedParcel.trackingId,
            status: updatedParcel.status,
            paymentStatus: updatedParcel.paymentStatus,
            codCollectedAmount: updatedParcel.codCollectedAmount,
          },
        };
      });

      res.status(responseStatus).json(responseBody);
    } catch (err) {
      sendError(res, err);
    } finally {
      if (session) {
        await session.endSession();
      }
    }
  }
);



 // POST /api/operator/parcels/:id/fail

router.post(
  "/:id/fail",
  verifyAuth,
  requireRole("operator"),
  async (req: Request, res: Response) => {
    let session: mongoose.ClientSession | undefined;

    try {
      const me = (req as AuthRequest).user!;
      const parcelId = String(req.params.id);
      const branchId = me.branchId;

      // Validate parcel ID
      if (!isValidObjectId(parcelId)) {
        res.status(404).json({
          success: false,
          message: "Parcel not found",
        });
        return;
      }

      // Validate assigned branch
      if (!branchId || !isValidObjectId(branchId)) {
        res.status(403).json({
          success: false,
          message: "No valid branch assigned",
        });
        return;
      }

      // Validate failure reason
      const schema = z.object({
        reason: z.string().trim().min(3).max(300),
      }).strict();

      const { reason } = schema.parse(req.body);

      session = await mongoose.startSession();

      let responseStatus = 500;
      let responseBody: Record<string, unknown> = {
        success: false,
        message: "Failed delivery update unsuccessful",
      };

      await session.withTransaction(async () => {
        const parcel = await Parcel.findById(parcelId).session(session!);

        if (!parcel) {
          responseStatus = 404;
          responseBody = {
            success: false,
            message: "Parcel not found",
          };
          return;
        }

        const isDestinationBranch =
          parcel.destinationBranchId.toString() === branchId;

        const isCurrentBranch =
          parcel.currentBranchId.toString() === branchId;

        if (
          parcel.status !== "OUT_FOR_DELIVERY" ||
          !isDestinationBranch ||
          !isCurrentBranch
        ) {
          responseStatus = 409;
          responseBody = {
            success: false,
            message: "Parcel is not currently out for delivery at this branch",
          };
          return;
        }

        const updatedParcel = await Parcel.findOneAndUpdate(
          {
            _id: parcelId,
            status: "OUT_FOR_DELIVERY",
            currentBranchId: branchId,
          },
          {
            $set: {
              status: "FAILED",
              failedReason: reason,
            },
            $inc: {
              attemptCount: 1,
            },
          },
          {
            new: true,
            runValidators: true,
            session,
          }
        );

        if (!updatedParcel) {
          responseStatus = 409;
          responseBody = {
            success: false,
            message: "Parcel was modified. Please try again.",
          };
          return;
        }

        await TrackingEvent.create(
          [
            {
              parcelId: updatedParcel._id,
              status: "FAILED",
              branchId: updatedParcel.currentBranchId,
              note: reason,
              actorId: String(me._id),
              actorRole: me.role,
            },
          ],
          { session }
        );

        responseStatus = 200;
        responseBody = {
          success: true,
          message: "Failed delivery recorded successfully",
          parcel: {
            _id: updatedParcel._id,
            trackingId: updatedParcel.trackingId,
            status: updatedParcel.status,
            failedReason: updatedParcel.failedReason,
            attemptCount: updatedParcel.attemptCount,
          },
        };
      });

      res.status(responseStatus).json(responseBody);
    } catch (err) {
      sendError(res, err);
    } finally {
      if (session) {
        await session.endSession();
      }
    }
  }
);



// Retry Failed Delivery

/* =========================================
   RETRY FAILED DELIVERY
   POST /:id/retry-delivery
========================================= */

router.post(
  "/:id/retry-delivery",
  verifyAuth,
  requireRole("operator"),
  async (req: Request, res: Response) => {
    const me = (req as AuthRequest).user;

    // Step 1: Check authenticated user
    if (!me) {
      return res.status(401).json({
        message: "Unauthorized",
      });
    }

    // Step 2: Check operator branch
    if (!me.branchId) {
      return res.status(403).json({
        message: "Operator branch not assigned",
      });
    }

    // Step 3: Validate Parcel ID
    const { id } = req.params;

    if (!isValidObjectId(id)) {
      return res.status(400).json({
        message: "Invalid parcel ID",
      });
    }

    // Step 4: Validate request body
    const schema = z
      .object({
        note: z.string().trim().max(300).optional(),
      })
      .strict();

    const parsed = schema.safeParse(req.body ?? {});

    if (!parsed.success) {
      return res.status(400).json({
        message: "Invalid request data",
        errors: parsed.error.flatten(),
      });
    }

    // Step 5: Start MongoDB transaction
    const session = await mongoose.startSession();

    try {
      await session.withTransaction(async () => {
        // Step 6: Find and update failed parcel
        const parcel = await Parcel.findOneAndUpdate(
          {
            _id: id,
            status: "FAILED",
            currentBranchId: me.branchId,
            destinationBranchId: me.branchId,
          },
          {
            $set: {
              status: "OUT_FOR_DELIVERY",
            },
            $unset: {
              failedReason: 1,
            },
          },
          {
            new: true,
            session,
          }
        );

        // Step 7: Check parcel eligibility
        if (!parcel) {
          throw new Error("PARCEL_NOT_ELIGIBLE");
        }

        // Step 8: Create tracking history
        await TrackingEvent.create(
          [
            {
              parcelId: parcel._id,
              status: "OUT_FOR_DELIVERY",
              branchId: parcel.destinationBranchId,
              note:
                parsed.data.note ||
                "Delivery attempt restarted",
              actorId: me._id,
              actorRole: me.role,
            },
          ],
          { session }
        );
      });

      // Step 9: Send success response
      return res.status(200).json({
        message: "Delivery retry started successfully",
      });
    } catch (error) {
      if (
        error instanceof Error &&
        error.message === "PARCEL_NOT_ELIGIBLE"
      ) {
        return res.status(409).json({
          message:
            "Parcel cannot be retried. It must be FAILED at your destination branch.",
        });
      }

      console.error("Retry delivery error:", error);

      return res.status(500).json({
        message: "Failed to retry delivery",
      });
    } finally {
      await session.endSession();
    }
  }
);



// GET /api/operator/parcels
// Operator: sees parcels currently at their assigned branch.
// Admin: can see all parcels or filter by a branch.


/* =========================================
   GET OPERATOR PARCELS
   GET /api/operator/parcels

   Operator:
   - Sees parcels currently at their branch.
   - Sees incoming IN_TRANSIT parcels.

   Admin:
   - Sees all parcels.
   - Can filter by current branch.
========================================= */


router.get(
  "/dashboard-stats",
  verifyAuth,
  requireRole("operator"),
  async (req: Request, res: Response) => {
    try {
      // 1. Get authenticated operator
      const me = (req as AuthRequest).user;

      if (!me) {
        return res.status(401).json({
          success: false,
          message: "Unauthorized",
        });
      }

      // 2. Validate operator branch
      const branchId = me.branchId;

      if (!branchId || !isValidObjectId(branchId)) {
        return res.status(403).json({
          success: false,
          message: "No valid branch assigned",
        });
      }

      const branchObjectId =
        new mongoose.Types.ObjectId(branchId);

      // 3. Count dashboard statistics
      const [
        atBranch,
        incoming,
        outForDelivery,
        failed,
      ] = await Promise.all([
        // Parcels currently at this branch
        Parcel.countDocuments({
          currentBranchId: branchObjectId,
          status: {
            $in: [
              "BOOKED",
              "RECEIVED_AT_ORIGIN",
              "RECEIVED_AT_DESTINATION",
            ],
          },
        }),

        // Parcels coming to this destination branch
        Parcel.countDocuments({
          destinationBranchId: branchObjectId,
          status: "IN_TRANSIT",
        }),

        // Parcels currently out for delivery
        Parcel.countDocuments({
          currentBranchId: branchObjectId,
          status: "OUT_FOR_DELIVERY",
        }),

        // Failed deliveries at this branch
        Parcel.countDocuments({
          currentBranchId: branchObjectId,
          status: "FAILED",
        }),
      ]);

      // 4. Send dashboard response
      return res.status(200).json({
        success: true,
        message: "Dashboard statistics fetched successfully",
        stats: {
          atBranch,
          incoming,
          outForDelivery,
          failed,
        },
      });
    } catch (err) {
      return sendError(res, err);
    }
  }
);




router.get(
  "/",
  verifyAuth,
  requireRole("operator", "admin"),
  async (req: Request, res: Response) => {
    try {
      const me = (req as AuthRequest).user!;

      // 1. Pagination
      const page = Math.max(
        1,
        parseInt(String(req.query.page ?? "1"), 10) || 1
      );

      const limit = Math.min(
        50,
        Math.max(
          1,
          parseInt(String(req.query.limit ?? "10"), 10) || 10
        )
      );

      // 2. Build filter conditions
      const conditions: Record<string, unknown>[] = [];

      // 3. Operator branch access
      if (me.role === "operator") {
        const branchId = me.branchId;

        if (!branchId || !isValidObjectId(branchId)) {
          return res.status(403).json({
            success: false,
            message: "Your account has no valid assigned branch",
          });
        }

        // Current branch parcels OR incoming transit parcels
        conditions.push({
          $or: [
            {
              currentBranchId: branchId,
            },
            {
              destinationBranchId: branchId,
              status: "IN_TRANSIT",
            },
          ],
        });
      }

      // 4. Admin branch filter
      if (me.role === "admin" && req.query.branchId) {
        const branchId = String(req.query.branchId);

        if (!isValidObjectId(branchId)) {
          return res.status(400).json({
            success: false,
            message: "Invalid branch ID",
          });
        }

        conditions.push({
          currentBranchId: branchId,
        });
      }

      // 5. Optional status filter
      const status =
        typeof req.query.status === "string"
          ? req.query.status
          : "";

      if (status) {
        if (
          !(PARCEL_STATUSES as readonly string[]).includes(status)
        ) {
          return res.status(400).json({
            success: false,
            message: "Invalid parcel status",
          });
        }

        conditions.push({
          status,
        });
      }

      // 6. Optional search
      const q =
        typeof req.query.q === "string"
          ? req.query.q.trim()
          : "";

      if (q) {
        const pattern = new RegExp(escapeRegex(q), "i");

        conditions.push({
          $or: [
            { trackingId: pattern },
            { "sender.name": pattern },
            { "receiver.name": pattern },
            { "receiver.phone": pattern },
          ],
        });
      }

      // 7. Final MongoDB filter
      const filter =
        conditions.length > 0
          ? { $and: conditions }
          : {};

      // 8. Fetch parcels and total count
      const [parcels, total] = await Promise.all([
        Parcel.find(filter)
          .sort({ createdAt: -1 })
          .skip((page - 1) * limit)
          .limit(limit)
          .select(
            "trackingId status paymentType paymentStatus weightKg deliveryCharge currentBranchId originBranchId destinationBranchId sender.name receiver.name receiver.phone receiver.area estimatedDeliveryDate createdAt"
          )
          .populate("currentBranchId", "name district")
          .populate("originBranchId", "name district")
          .populate("destinationBranchId", "name district")
          .lean(),

        Parcel.countDocuments(filter),
      ]);

      // 9. Success response
      return res.status(200).json({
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
      return sendError(res, err);
    }
  }
);

// ---------- GET /api/operator/dashboard  (frontend-এর জন্য) ----------
router.get(
  "/dashboard",
  verifyAuth,
  requireRole("operator"),
  async (req: Request, res: Response) => {
    try {
      const me = (req as AuthRequest).user!;
      const branchId = me.branchId;

      if (!branchId || !isValidObjectId(branchId)) {
        return res.status(403).json({
          success: false,
          message: "No valid branch assigned",
        });
      }

      const b = new mongoose.Types.ObjectId(String(branchId));

      const [booked, atBranch, incoming, outForDelivery] = await Promise.all([
        Parcel.countDocuments({ originBranchId: b, status: "BOOKED" }),
        Parcel.countDocuments({
          currentBranchId: b,
          status: { $in: ["RECEIVED_AT_ORIGIN", "RECEIVED_AT_DESTINATION", "FAILED"] },
        }),
        Parcel.countDocuments({ destinationBranchId: b, status: "IN_TRANSIT" }),
        Parcel.countDocuments({ destinationBranchId: b, status: "OUT_FOR_DELIVERY" }),
      ]);

      return res.status(200).json({
        success: true,
        counters: { booked, atBranch, incoming, outForDelivery },
      });
    } catch (err) {
      return sendError(res, err);
    }
  }
);

// ---------- GET /api/operator/parcels?view=... (frontend-এর জন্য) ----------
router.get(
  "/parcels",
  verifyAuth,
  requireRole("operator"),
  async (req: Request, res: Response) => {
    try {
      const me = (req as AuthRequest).user!;
      const branchId = me.branchId;

      if (!branchId || !isValidObjectId(branchId)) {
        return res.status(403).json({
          success: false,
          message: "No valid branch assigned",
        });
      }

      const b = new mongoose.Types.ObjectId(String(branchId));
      const AT_BRANCH = ["RECEIVED_AT_ORIGIN", "RECEIVED_AT_DESTINATION", "FAILED"];

      const view = typeof req.query.view === "string" ? req.query.view : "at-branch";
      const q = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 100) : "";
      const requestedStatus = typeof req.query.status === "string" ? req.query.status : "";

      const page = Math.max(1, parseInt(String(req.query.page ?? "1"), 10) || 1);
      const limit = Math.min(50, Math.max(1, parseInt(String(req.query.limit ?? "10"), 10) || 10));

      if (requestedStatus && !(PARCEL_STATUSES as readonly string[]).includes(requestedStatus)) {
        return res.status(400).json({ success: false, message: "Invalid parcel status" });
      }

      let filter: Record<string, any>;

      if (view === "booked") {
        filter = { originBranchId: b, status: "BOOKED" };
      } else if (view === "incoming") {
        filter = { destinationBranchId: b, status: "IN_TRANSIT" };
      } else if (view === "destined") {
        filter = { destinationBranchId: b, status: { $nin: ["DELIVERED", "CANCELLED"] } };
      } else if (view === "out-for-delivery") {
        filter = { destinationBranchId: b, status: "OUT_FOR_DELIVERY" };
      } else if (view === "at-branch") {
        filter = { currentBranchId: b, status: { $in: AT_BRANCH } };
      } else {
        return res.status(400).json({ success: false, message: "Invalid parcel view" });
      }

      if (requestedStatus) {
        const current = filter.status;
        const allowed =
          typeof current === "string"
            ? current === requestedStatus
            : current?.$in
            ? current.$in.includes(requestedStatus)
            : current?.$nin
            ? !current.$nin.includes(requestedStatus)
            : true;

        filter.status = allowed ? requestedStatus : { $in: [] };
      }

      if (q) {
        const pattern = new RegExp(escapeRegex(q), "i");
        filter.$or = [
          { trackingId: pattern },
          { "sender.name": pattern },
          { "receiver.name": pattern },
          { "receiver.phone": pattern },
        ];
      }

      const [parcels, total] = await Promise.all([
        Parcel.find(filter)
          .sort({ createdAt: -1 })
          .skip((page - 1) * limit)
          .limit(limit)
          .select(
            "trackingId status paymentType paymentStatus codAmountDue weightKg deliveryCharge sender receiver originBranchId destinationBranchId createdAt"
          )
          .populate("originBranchId", "name district")
          .populate("destinationBranchId", "name district")
          .lean(),
        Parcel.countDocuments(filter),
      ]);

      return res.status(200).json({
        success: true,
        parcels,
        pagination: { page, limit, total, pages: Math.ceil(total / limit) },
      });
    } catch (err) {
      return sendError(res, err);
    }
  }
);
export default router;