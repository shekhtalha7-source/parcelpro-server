
import { Router } from "express";
import type { Request, Response } from "express";
import { isValidObjectId } from "mongoose";

import { z } from "zod";

import {
  verifyAuth,
  requireRole,
} from "../middlewares/auth.middleware.js";

import Branch from "../models/Branch.js";
import type { IBranch } from "../models/Branch.js";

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

export default router;
