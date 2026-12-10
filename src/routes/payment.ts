
import { Router } from "express";
import type { Request, Response } from "express";
import { randomBytes } from "crypto";
import { z } from "zod";

import {
  verifyAuth,
  AuthRequest,
} from "../middlewares/auth.middleware.js";

import Parcel from "../models/Parcel.js";
import Payment from "../models/Payment.js";

import { sendError } from "../utils/sendError.js";

const router = Router();

// Validate customer information
const paymentSchema = z.object({
  parcelId: z.string().min(1),

  customerName: z.string().trim().min(2),
  customerEmail: z.string().email(),
  customerPhone: z.string().trim().min(7),
  customerAddress: z.string().trim().min(3),
  customerCity: z.string().trim().min(2),
});

// SSLCommerz response structure
interface SSLResponse {
  status?: string;
  failedreason?: string;
  GatewayPageURL?: string;
  sessionkey?: string;
}

// POST /api/payments/initiate
router.post(
  "/initiate",
  verifyAuth,
  async (req: Request, res: Response) => {
    try {
      // 1. Validate request data
      const data = paymentSchema.parse(req.body);

      // 2. Get logged-in customer
      const currentUser = (req as AuthRequest).user;

      if (!currentUser) {
        res.status(401).json({
          success: false,
          message: "Please login first",
        });
        return;
      }

      const customerId = String(currentUser._id);

      // 3. Find parcel in database
      const parcel = await Parcel.findById(data.parcelId);

      if (!parcel) {
        res.status(404).json({
          success: false,
          message: "Parcel not found",
        });
        return;
      }

      // 4. Check parcel ownership
      if (String(parcel.customerId) !== customerId) {
        res.status(403).json({
          success: false,
          message: "You cannot pay for this parcel",
        });
        return;
      }

      // 5. Check whether already paid
      if (parcel.paymentStatus === "PAID") {
        res.status(400).json({
          success: false,
          message: "This parcel is already paid",
        });
        return;
      }

      const existingPayment = await Payment.findOne({
        parcelId: parcel._id,
        status: "PAID",
      });

      if (existingPayment) {
        res.status(400).json({
          success: false,
          message: "Payment already completed",
        });
        return;
      }

      // 6. Calculate amount from database
      const amount = Number(parcel.deliveryCharge);

      if (!Number.isFinite(amount) || amount <= 0) {
        res.status(400).json({
          success: false,
          message: "Invalid parcel delivery charge",
        });
        return;
      }

      // 7. Generate unique transaction ID
      const tranId =
        `PCL${Date.now().toString(36)}${randomBytes(5).toString("hex")}`;

      // 8. Save payment before contacting gateway
      const payment = await Payment.create({
        parcelId: parcel._id,
        customerId,
        amount,
        currency: "BDT",
        tranId,
        status: "INITIATED",
      });

      try {
        // 9. Get SSLCommerz credentials
        const storeId = process.env.SSL_STORE_ID;
        const storePassword = process.env.SSL_STORE_PASSWORD;
        const isLive = process.env.SSL_IS_LIVE === "true";

        const serverUrl = process.env.SERVER_URL?.replace(/\/$/, "");

        const clientUrl = process.env.CLIENT_URL?.replace(/\/$/, "");

        if (!storeId || !storePassword || !serverUrl || !clientUrl) {
          throw new Error("Payment environment variables are missing");
        }

        // 10. Select sandbox or live API
        const gatewayUrl = isLive
          ? "https://securepay.sslcommerz.com/gwprocess/v4/api.php"
          : "https://sandbox.sslcommerz.com/gwprocess/v4/api.php";

        // 11. Prepare payment information
        const gatewayData = new URLSearchParams({
          store_id: storeId,
          store_passwd: storePassword,

          total_amount: amount.toFixed(2),
          currency: "BDT",
          tran_id: tranId,

          success_url: `${serverUrl}/api/payments/ssl/success`,
          fail_url: `${serverUrl}/api/payments/ssl/fail`,
          cancel_url: `${serverUrl}/api/payments/ssl/cancel`,
          ipn_url: `${serverUrl}/api/payments/ssl/ipn`,

          shipping_method: "Courier",
          product_name: "Parcel Delivery",
          product_category: "Courier Service",
          product_profile: "physical-goods",

          cus_name: data.customerName,
          cus_email: data.customerEmail,
          cus_phone: data.customerPhone,
          cus_add1: data.customerAddress,
          cus_city: data.customerCity,
          cus_country: "Bangladesh",
        });

        // 12. Send request to SSLCommerz
        const response = await fetch(gatewayUrl, {
          method: "POST",
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
          },
          body: gatewayData,
          signal: AbortSignal.timeout(30000),
        });

        if (!response.ok) {
          throw new Error("SSLCommerz connection failed");
        }

        const result =
          (await response.json()) as SSLResponse;

        // 13. Check gateway response
        if (
          result.status !== "SUCCESS" ||
          !result.GatewayPageURL
        ) {
          throw new Error(
            result.failedreason || "Payment session creation failed"
          );
        }

        // 14. Verify the returned payment URL
        const paymentUrl = new URL(result.GatewayPageURL);

        if (
          paymentUrl.protocol !== "https:" ||
          !paymentUrl.hostname.endsWith(".sslcommerz.com")
        ) {
          throw new Error("Invalid payment gateway URL");
        }

        // 15. Send payment URL to frontend
        res.status(200).json({
          success: true,
          message: "Payment session created",
          paymentUrl: result.GatewayPageURL,
          tranId,
          paymentId: payment._id,
        });

      } catch (gatewayError) {
        // Payment session failed
        payment.status = "FAILED";
        await payment.save();

        throw gatewayError;
      }

    } catch (error) {
      sendError(res, error);
    }
  }
);

export default router;
