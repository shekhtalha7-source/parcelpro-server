
import { Router } from "express";
import type { Request, Response } from "express";
import { isValidObjectId } from "mongoose";

import { z } from "zod";

import {
  verifyAuth,
  requireRole,
} from "../middlewares/auth.middleware.js";
import User from "../models/User.js";
import Branch from "../models/Branch.js";
import type { IBranch } from "../models/Branch.js";
import Parcel, { PARCEL_STATUSES } from "../models/Parcel.js";
import TrackingEvent from "../models/TrackingEvent.js";


import { sendError } from "../utils/sendError.js";

const router = Router();

// Protect every route in this file
router.use(verifyAuth, requireRole("admin"));

// Branch data validation
const branchSchema = z.object({
  code: z.string().trim().min(2),
  name: z.string().trim().min(2),
  division: z.string().trim().min(2),
  district: z.string().trim().min(2),

  area: z.string().trim().optional(),
  address: z.string().trim().optional(),

  lat: z.coerce.number().min(-90).max(90).optional(),
  lng: z.coerce.number().min(-180).max(180).optional(),

  isActive: z.boolean().optional(),
});

// GET: Read branches with filtering and pagination
router.get(
  "/branches",
  async (req: Request, res: Response) => {
    try {
      const {
        district,
        division,
        isActive,
        page,
        limit,
      } = req.query;

      // Default pagination values
      const currentPage = Math.max(1, Number(page) || 1);

      const pageSize = Math.min(
        100,
        Math.max(1, Number(limit) || 10)
      );

      // Calculate how many documents to skip
      const skip = (currentPage - 1) * pageSize;

      // Build database filter
      const filter: {
  district?: string;
  division?: string;
  isActive?: boolean;
} = {};

      if (typeof district === "string" && district.trim()) {
        filter.district = district.trim();
      }

      if (typeof division === "string" && division.trim()) {
        filter.division = division.trim();
      }

      if (isActive === "true") {
        filter.isActive = true;
      } else if (isActive === "false") {
        filter.isActive = false;
      }

      // Get matching branches and total count
      const [branches, total] = await Promise.all([
        Branch.find(filter)
          .sort({ district: 1, name: 1 })
          .skip(skip)
          .limit(pageSize)
          .lean(),

        Branch.countDocuments(filter),
      ]);

      res.status(200).json({
        success: true,
        total,
        page: currentPage,
        limit: pageSize,
        totalPages: Math.ceil(total / pageSize),
        branches,
      });
    } catch (error) {
      sendError(res, error);
    }
  }
);

// POST: Create a new branch
router.post(
  "/branches",
  async (req: Request, res: Response) => {
    try {
      const data = branchSchema.parse(req.body);

      const branch = await Branch.create(data);

      res.status(201).json({
        success: true,
        message: "Branch created successfully",
        branch,
      });
    } catch (error) {
      sendError(res, error);
    }
  }
);

// PATCH: Update an existing branch
router.patch(
  "/branches/:id",
  async (req: Request, res: Response) => {
    try {
      const id = String(req.params.id);

      if (!isValidObjectId(id)) {
        res.status(404).json({
          success: false,
          message: "Branch not found",
        });
        return;
      }

      const data = branchSchema
        .partial()
        .refine(
          (value) => Object.keys(value).length > 0,
          "Provide at least one field to update"
        )
        .parse(req.body);

      const branch = await Branch.findByIdAndUpdate(
        id,
        { $set: data },
        {
          new: true,
          runValidators: true,
        }
      );

      if (!branch) {
        res.status(404).json({
          success: false,
          message: "Branch not found",
        });
        return;
      }

      res.status(200).json({
        success: true,
        message: "Branch updated successfully",
        branch,
      });
    } catch (error) {
      sendError(res, error);
    }
  }
);


// GET: Show all customers for Admin

// GET: All customers with search and pagination
router.get("/customers", async (req, res) => {
  try {
    // 1. Get page and limit from URL
    const page = Math.max(
      1,
      Number(req.query.page) || 1
    );

    const limit = Math.min(
      50,
      Math.max(1, Number(req.query.limit) || 10)
    );

    // 2. Get search text
    const search =
      typeof req.query.q === "string"
        ? req.query.q.trim()
        : "";

    // 3. Create database filter
    const filter: Record<string, unknown> = {
      role: "customer",
    };

    // 4. Search by name, email or phone
    if (search) {
      const safeSearch = search.replace(
        /[.*+?^${}()|[\]\\]/g,
        "\\$&"
      );

      const searchRegex = new RegExp(safeSearch, "i");

      filter.$or = [
        { name: searchRegex },
        { email: searchRegex },
        { phone: searchRegex },
      ];
    }

    // 5. Get customers and total count together
    const [customers, total] = await Promise.all([
      User.find(filter)
        .select("name email phone role status branchId")
        .sort({ _id: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),

      User.countDocuments(filter),
    ]);

    // 6. Send response
    return res.status(200).json({
      success: true,
      customers,
      pagination: {
        page,
        limit,
        total,
        pages: Math.ceil(total / limit),
      },
    });
  } catch (error) {
    console.error("Customer list error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to load customers",
    });
  }
});





/*
  GET: Show all operators, including suspended operators
*/
router.get("/operators", async (req, res) => {
  try {
    const operators = await User.find({
      role: "operator",
    })
      .select("name email phone role status branchId")
      .sort({ name: 1 })
      .lean();

    return res.status(200).json({
      success: true,
      operators,
    });
  } catch (error) {
    console.error("Operator list error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to load operators",
    });
  }
});


/*
  GET: All parcels for Admin
  Supports search, status filter and pagination
*/

router.get("/parcels", async (req, res) => {
  try {
    // 1. Get pagination values
    const page = Math.max(
      1,
      Number(req.query.page) || 1
    );

    const limit = Math.min(
      50,
      Math.max(1, Number(req.query.limit) || 10)
    );

    // 2. Get search and status filter
    const search =
      typeof req.query.q === "string"
        ? req.query.q.trim()
        : "";

    const status =
      typeof req.query.status === "string"
        ? req.query.status
        : "";

    // 3. Build database filter
    const filter: Record<string, unknown> = {};

    // Check whether requested status is valid
    if (status) {
      if (
        !PARCEL_STATUSES.includes(
          status as (typeof PARCEL_STATUSES)[number]
        )
      ) {
        return res.status(400).json({
          success: false,
          message: "Invalid parcel status",
        });
      }

      filter.status = status;
    }

    // 4. Search by tracking ID, sender or receiver
    if (search) {
      const safeSearch = search.replace(
        /[.*+?^${}()|[\]\\]/g,
        "\\$&"
      );

      const searchRegex = new RegExp(safeSearch, "i");

      filter.$or = [
        { trackingId: searchRegex },
        { "sender.name": searchRegex },
        { "sender.phone": searchRegex },
        { "receiver.name": searchRegex },
        { "receiver.phone": searchRegex },
      ];
    }

    // 5. Get parcels and total count together
    const [parcels, total] = await Promise.all([
      Parcel.find(filter)
        .populate(
          "originBranchId",
          "name district"
        )
        .populate(
          "destinationBranchId",
          "name district"
        )
        .populate(
          "currentBranchId",
          "name district"
        )
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),

      Parcel.countDocuments(filter),
    ]);

    // 6. Send response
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
  } catch (error) {
    console.error("Admin parcel list error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to load parcels",
    });
  }
});

// GET: View one parcel with complete tracking history

router.get("/parcels/:id", async (req, res) => {
  try {
    // 1. Get parcel ID from URL
    const { id } = req.params;

    // 2. Check whether the ID is a valid MongoDB ObjectId
    if (!isValidObjectId(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid parcel ID",
      });
    }

    // 3. Find the parcel and get branch information
    const parcel = await Parcel.findById(id)
      .populate("originBranchId", "name district")
      .populate("destinationBranchId", "name district")
      .populate("currentBranchId", "name district")
      .lean();

    // 4. If parcel does not exist
    if (!parcel) {
      return res.status(404).json({
        success: false,
        message: "Parcel not found",
      });
    }

    // 5. Find all tracking events of this parcel
    const trackingHistory = await TrackingEvent.find({
      parcelId: parcel._id,
    })
      .populate("branchId", "name district")
      .sort({ createdAt: 1 })
      .lean();

    // 6. Send parcel and tracking history
    return res.status(200).json({
      success: true,
      parcel,
      trackingHistory,
    });
  } catch (error) {
    console.error("Admin parcel details error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to load parcel details",
    });
  }
});


// PATCH: Suspend or Reactivate a customer or operator
router.patch("/users/:id/status", async (req, res) => {
  try {
    // 1. Get ID and new status
    const { id } = req.params;
    const { status } = req.body;

    // 2. Validate MongoDB ID
    if (!isValidObjectId(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid user ID",
      });
    }

    // 3. Allow only active or suspended
    if (!["active", "suspended"].includes(status)) {
      return res.status(400).json({
        success: false,
        message: "Status must be active or suspended",
      });
    }

    // 4. Find the user
    const user = await User.findById(id);

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "User not found",
      });
    }

    // 5. Do not change admin status here
    if (user.role === "admin") {
      return res.status(403).json({
        success: false,
        message: "Admin status cannot be changed here",
      });
    }

    // 6. Allow only customer and operator
    if (!["customer", "operator"].includes(user.role)) {
      return res.status(400).json({
        success: false,
        message: "Invalid user role",
      });
    }

    // 7. Update and save
    user.status = status;
    await user.save();

    // 8. Send response
    return res.status(200).json({
      success: true,
      message: `${user.role} ${status} successfully`,
      user: {
        _id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        status: user.status,
        branchId: user.branchId,
      },
    });
  } catch (error) {
    console.error("User status update error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to update user status",
    });
  }
});


/*
  PATCH: Convert operator to customer
  or assign a customer as operator
*/
router.patch("/users/:id/role", async (req, res) => {
  try {
    const { id } = req.params;
    const { role, branchId } = req.body;

    if (!isValidObjectId(id)) {
      return res.status(400).json({
        success: false,
        message: "Invalid user ID",
      });
    }

    if (!["customer", "operator"].includes(role)) {
      return res.status(400).json({
        success: false,
        message: "Role must be customer or operator",
      });
    }

    const user = await User.findById(id);

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "User not found",
      });
    }

    // Do not allow this route to change admin accounts
    if (user.role === "admin") {
      return res.status(403).json({
        success: false,
        message: "Admin role cannot be changed here",
      });
    }

    if (user.status === "suspended" || user.status === "deactivated") {
      return res.status(400).json({
        success: false,
        message: "Reactivate this user before changing their role",
      });
    }

    if (role === "operator") {
      if (!branchId || !isValidObjectId(branchId)) {
        return res.status(400).json({
          success: false,
          message: "A valid branch ID is required",
        });
      }

      const branch = await Branch.findOne({
        _id: branchId,
        isActive: true,
      });

      if (!branch) {
        return res.status(404).json({
          success: false,
          message: "Active branch not found",
        });
      }

      user.role = "operator";
      user.branchId = String(branch._id);
    } else {
      user.role = "customer";
      user.branchId = "";
    }

    await user.save();

    return res.status(200).json({
      success: true,
      message: `User role changed to ${role}`,
      user: {
        _id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        status: user.status,
        branchId: user.branchId,
      },
    });
  } catch (error) {
    console.error("User role update error:", error);

    return res.status(500).json({
      success: false,
      message: "Failed to update user role",
    });
  }
});

// GET: Admin Dashboard Overview
router.get(
  "/overview",
  async (req: Request, res: Response) => {
    try {
      // 1. Count users, branches and parcels
      const [
        totalCustomers,
        totalOperators,
        totalBranches,
        activeBranches,
        totalParcels,
        parcelStatusCounts,
        recentActivities,
      ] = await Promise.all([
        User.countDocuments({ role: "customer" }),

        User.countDocuments({ role: "operator" }),

        Branch.countDocuments(),

        Branch.countDocuments({ isActive: true }),

        Parcel.countDocuments(),

        // Count parcels for every available status
        Promise.all(
          PARCEL_STATUSES.map(async (status) => ({
            status,
            count: await Parcel.countDocuments({ status }),
          }))
        ),

        // Get the latest 8 tracking activities
        TrackingEvent.find()
          .sort({ createdAt: -1 })
          .limit(8)
          .select("parcelId status branchId note actorRole createdAt")
          .populate("parcelId", "trackingId")
          .populate("branchId", "name district")
          .lean(),
      ]);

      // 2. Convert status counts into an easy-to-use object
      const parcelStatuses = Object.fromEntries(
        parcelStatusCounts.map((item) => [
          item.status,
          item.count,
        ])
      );

      // 3. Send dashboard data to frontend
      return res.status(200).json({
        success: true,

        overview: {
          totalCustomers,
          totalOperators,
          totalBranches,
          activeBranches,
          totalParcels,

          parcelStatuses,

          recentActivities,
        },
      });
    } catch (error) {
      console.error("Admin overview error:", error);
      return sendError(res, error);
    }
  }
);


export default router;
