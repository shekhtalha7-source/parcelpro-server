import { Router } from "express";
import type { Request, Response } from "express";
import { randomBytes } from "crypto";
import { z } from "zod";
import mongoose from "mongoose";

import {
  verifyAuth,
  AuthRequest,
} from "../middlewares/auth.middleware.js";

import Parcel from "../models/Parcel.js";
import Payment from "../models/Payment.js";

import { sendError } from "../utils/sendError.js";

const router = Router();

/* ==================================================================
   PART 1: TYPES AND RULES
================================================================== */

// Rules for the data the frontend sends us (zod validation)
const paymentSchema = z.object({
  parcelId: z.string().min(1),

  customerName: z.string().trim().min(2),
  customerEmail: z.string().email().optional(),
  customerPhone: z.string().trim().min(7),
  customerAddress: z.string().trim().min(3),
  customerCity: z.string().trim().min(2),
});

// Answer SSLCommerz sends when we CREATE a payment session
interface SSLResponse {
  status?: string;
  failedreason?: string;
  GatewayPageURL?: string;
  sessionkey?: string;
}

// Answer SSLCommerz sends when we VALIDATE a payment
interface SSLValidationResponse {
  status?: string;
  tran_id?: string;
  val_id?: string;
  amount?: string;
  currency?: string;
  currency_type?: string;
  bank_tran_id?: string;
  risk_level?: string;
  [key: string]: unknown;
}

// What our validation helper can answer
type PaymentResult = "PAID" | "ALREADY_PAID" | "REVIEW" | "INVALID";

// Reads CLIENT_URL from .env (frontend address) and removes a trailing "/"
const getClientUrl = (): string => {
  const url = process.env.CLIENT_URL?.replace(/\/$/, "");

  if (!url) {
    throw new Error("CLIENT_URL is missing");
  }

  return url;
};

/* ==================================================================
   PART 2: INITIATE PAYMENT  ->  POST /api/payments/initiate
   verifyAuth runs FIRST. It checks login and puts the user in req.user.
================================================================== */
router.post(
  "/initiate",
  verifyAuth,
  async (req: Request, res: Response) => {
    try {
      // STEP 1: Validate the request body
      const data = paymentSchema.parse(req.body);

      // STEP 2: Get the logged-in user
      const currentUser = (req as AuthRequest).user;

      if (!currentUser) {
        res.status(401).json({
          success: false,
          message: "Unauthorized",
        });
        return;
      }

      if (currentUser.role !== "customer") {
        res.status(403).json({
          success: false,
          message: "Only customers can initiate parcel payment",
        });
        return;
      }

      if (currentUser.status !== "active") {
        res.status(403).json({
          success: false,
          message: "Your account is not active",
        });
        return;
      }

      const customerId = String(currentUser._id);

      // STEP 3: Find the parcel in the database
      const parcel = await Parcel.findById(data.parcelId);

      if (!parcel) {
        res.status(404).json({
          success: false,
          message: "Parcel not found",
        });
        return;
      }

      // STEP 4: Make sure this parcel belongs to this customer
      if (String(parcel.customerId) !== customerId) {
        res.status(403).json({
          success: false,
          message: "You cannot pay for this parcel",
        });
        return;
      }

      // STEP 4.5: Only PREPAID parcels can use online payment.
      // COD parcels are paid in cash when delivered.
      if (parcel.paymentType !== "PREPAID") {
        res.status(400).json({
          success: false,
          message: "COD parcels cannot use online payment",
        });
        return;
      }

      // STEP 5: Make sure it is not already paid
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

      // STEP 6: Get the amount from OUR database (never from the frontend)
      const amount = Number(parcel.deliveryCharge);

      if (!Number.isFinite(amount) || amount < 10 || amount > 500000) {
        res.status(400).json({
          success: false,
          message: "Payment amount must be between 10 and 500000 BDT",
        });
        return;
      }

      // STEP 7: Make a unique transaction ID
      const tranId = `PCL${Date.now().toString(36)}${randomBytes(5).toString("hex")}`;

      // STEP 8: Save the payment as INITIATED before calling the gateway
      const payment = await Payment.create({
        parcelId: parcel._id,
        customerId,
        amount,
        currency: "BDT",
        tranId,
        status: "INITIATED",
      });

      // The inner try/catch handles gateway problems only.
      try {
        // STEP 9: Read secrets from the .env file
        const storeId = process.env.SSL_STORE_ID;
        const storePassword = process.env.SSL_STORE_PASSWORD;
        const isLive = process.env.SSL_IS_LIVE === "true";
        const serverUrl = process.env.SERVER_URL?.replace(/\/$/, "");
        const clientUrl = process.env.CLIENT_URL?.replace(/\/$/, "");

        if (!storeId || !storePassword || !serverUrl || !clientUrl) {
          throw new Error("Payment environment variables are missing");
        }

        // STEP 10: Choose sandbox (testing) or live (real money)
        const gatewayUrl = isLive
          ? "https://securepay.sslcommerz.com/gwprocess/v4/api.php"
          : "https://sandbox.sslcommerz.com/gwprocess/v4/api.php";

        // STEP 11: Prepare the data to send to SSLCommerz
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
         cus_email:data.customerEmail ?? currentUser.email,
          cus_phone: data.customerPhone,
          cus_add1: data.customerAddress,
          
         cus_city: data.customerCity ?? "Dhaka",
        });

        // STEP 12: Send the request to SSLCommerz
        const response = await fetch(gatewayUrl, {
          method: "POST",
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
          },
          body: gatewayData,
          signal: AbortSignal.timeout(30000), // give up after 30 seconds
        });

        if (!response.ok) {
          throw new Error("SSLCommerz connection failed");
        }

        const result = (await response.json()) as SSLResponse;

        // STEP 13: Check that the gateway really said SUCCESS
        if (
          result.status !== "SUCCESS" ||
          !result.GatewayPageURL ||
          !result.sessionkey
        ) {
          throw new Error(
            result.failedreason || "Payment session creation failed"
          );
        }

        // STEP 14: Save the gateway info on our payment record
        payment.sessionkey = result.sessionkey;
        payment.gatewayStatus = result.status;
        await payment.save();

        // STEP 15: Make sure the payment URL is really from SSLCommerz
        const paymentUrl = new URL(result.GatewayPageURL);

        if (
          paymentUrl.protocol !== "https:" ||
          !paymentUrl.hostname.endsWith(".sslcommerz.com")
        ) {
          throw new Error("Invalid payment gateway URL");
        }

        // STEP 16: Send the payment URL to the frontend
        res.status(200).json({
          success: true,
          message: "Payment session created",
          paymentUrl: result.GatewayPageURL,
          tranId,
          paymentId: payment._id,
        });
      } catch (gatewayError) {
        // Something failed after we saved the payment, so mark it FAILED
        payment.status = "FAILED";
        await payment.save();

        throw gatewayError; // pass it to the outer catch
      }
    } catch (error) {
      sendError(res, error);
    }
  }
);

/* ---------------------------------------------------------
   PART D: Verify payment directly with SSLCommerz

   Never trust only the success callback.
   Ask SSLCommerz whether the transaction is really valid.
---------------------------------------------------------- */

const verifySSLPayment = async (
  tranId: string,
  valId: string
): Promise<PaymentResult> => {
  // STEP 1: Get our SSLCommerz credentials
  const storeId = process.env.SSL_STORE_ID;
  const storePassword = process.env.SSL_STORE_PASSWORD;
  const isLive = process.env.SSL_IS_LIVE === "true";

  if (!storeId || !storePassword) {
    throw new Error("SSLCommerz credentials are missing");
  }

  // STEP 2: Find the payment we created earlier
  const payment = await Payment.findOne({ tranId });

  if (!payment) {
    return "INVALID";
  }

  // STEP 3: Choose sandbox or live validation URL
  const validationUrl = isLive
    ? "https://securepay.sslcommerz.com/validator/api/validationserverAPI.php"
    : "https://sandbox.sslcommerz.com/validator/api/validationserverAPI.php";

  // STEP 4: Prepare validation request
  const params = new URLSearchParams({
    val_id: valId,
    store_id: storeId,
    store_passwd: storePassword,
    format: "json",
  });

  // STEP 5: Ask SSLCommerz to verify the transaction
  const response = await fetch(
    `${validationUrl}?${params.toString()}`,
    {
      method: "GET",
      signal: AbortSignal.timeout(30000),
    }
  );

  if (!response.ok) {
    throw new Error("SSLCommerz validation request failed");
  }

  const result =
    (await response.json()) as SSLValidationResponse;

  // STEP 6: Check transaction ID and validation ID
  if (
    result.tran_id !== payment.tranId ||
    result.val_id !== valId
  ) {
    return "INVALID";
  }

  // STEP 7: Check amount and currency
  const gatewayAmount = Number(result.amount);

  if (
    !Number.isFinite(gatewayAmount) ||
    gatewayAmount.toFixed(2) !== payment.amount.toFixed(2) ||
    payment.currency !== "BDT" ||
    result.currency !== "BDT"
  ) {
    return "INVALID";
  }

  // STEP 8: Check the real transaction status
  if (
    result.status !== "VALID" &&
    result.status !== "VALIDATED"
  ) {
    return "INVALID";
  }

  // STEP 9: Risky transactions need manual review
  if (result.risk_level === "1") {
    await Payment.updateOne(
      { _id: payment._id, status: "INITIATED" },
      {
        $set: {
          gatewayStatus: "REVIEW_REQUIRED",
          valId,
          rawResponse: result,
        },
      }
    );

    return "REVIEW";
  }

  // STEP 10: Update Payment and Parcel together
  const session = await mongoose.startSession();

   let finalResult: PaymentResult = "INVALID";

  try {
   

    await session.withTransaction(async () => {
      // Check the payment again inside the transaction
      const currentPayment = await Payment.findOne({
        _id: payment._id,
        status: "INITIATED",
      }).session(session);

      // If already paid, do not process it again
      if (!currentPayment) {
        const alreadyPaid = await Payment.findOne({
          _id: payment._id,
          status: "PAID",
        }).session(session);

        finalResult = alreadyPaid ? "ALREADY_PAID" : "INVALID";
        return;
      }

      // Update only the correct customer's PREPAID parcel
      const updatedParcel = await Parcel.findOneAndUpdate(
        {
          _id: currentPayment.parcelId,
          customerId: currentPayment.customerId,
          paymentType: "PREPAID",
          paymentStatus: "UNPAID",
        },
        {
          $set: { paymentStatus: "PAID" },
        },
        {
          new: true,
          session,
        }
      );

      if (!updatedParcel) {
        throw new Error("Parcel payment could not be updated");
      }

      // Now mark the Payment document as PAID
      currentPayment.status = "PAID";
      currentPayment.valId = valId;
      currentPayment.bankTranId = result.bank_tran_id;
      currentPayment.gatewayStatus = result.status;
      currentPayment.rawResponse = result;
      currentPayment.paidAt = new Date();

      await currentPayment.save({ session });

      finalResult = "PAID";
    });

    
  } finally {
    // Always close the database session
    await session.endSession();
  }
 // Return the final payment result
  return finalResult;
};
/* ---------------------------------------------------------
   PART E: SUCCESS CALLBACK

   Customer returns here after successful checkout.
   We still verify payment with SSLCommerz.
---------------------------------------------------------- */



router.post("/ssl/success", async (req: Request, res: Response) => {
  try {
    const tranId = String(req.body.tran_id || "");
    const valId = String(req.body.val_id || "");

    if (!tranId || !valId) {
      res.status(400).send("Invalid payment information");
      return;
    }

    // Verify payment directly with SSLCommerz.
    const result = await verifySSLPayment(tranId, valId);

    const clientUrl = getClientUrl();

    // Payment successfully verified.
    if (result === "PAID" || result === "ALREADY_PAID") {
      res.redirect(
        `${clientUrl}/payment?status=success&tranId=${encodeURIComponent(tranId)}`
      );
      return;
    }

    // Payment needs further review.
    if (result === "REVIEW") {
      res.redirect(
        `${clientUrl}/payment?status=pending&tranId=${encodeURIComponent(tranId)}`
      );
      return;
    }

    // Payment could not be verified.
    res.redirect(
      `${clientUrl}/payment?status=failed&tranId=${encodeURIComponent(tranId)}`
    );

  } catch (error) {
    sendError(res, error);
  }
});


/* ---------------------------------------------------------
   PART F: FAILED CALLBACK

   Do not trust this callback as proof of payment status.
   We only redirect the customer to the failed page.
---------------------------------------------------------- */



router.post("/ssl/fail", (req: Request, res: Response) => {
  const clientUrl = getClientUrl();
  const tranId = String(req.body.tran_id || "");

  res.redirect(
    `${clientUrl}/payment?status=failed&tranId=${encodeURIComponent(tranId)}`
  );
});


/* ---------------------------------------------------------
   PART G: CANCEL CALLBACK

   Customer cancelled the checkout.
---------------------------------------------------------- */



router.post("/ssl/cancel", (req: Request, res: Response) => {
  const clientUrl = getClientUrl();
  const tranId = String(req.body.tran_id || "");

  res.redirect(
    `${clientUrl}/payment?status=cancelled&tranId=${encodeURIComponent(tranId)}`
  );
});

/* ---------------------------------------------------------
   PART H: IPN CALLBACK

   IPN means Instant Payment Notification.
   SSLCommerz can notify our backend even if the customer
   does not return to our website.
---------------------------------------------------------- */

router.post("/ssl/ipn", async (req: Request, res: Response) => {
  try {
    const tranId = String(req.body.tran_id || "");
    const valId = String(req.body.val_id || "");

    if (!tranId || !valId) {
      res.status(400).send("Invalid IPN information");
      return;
    }

    // Verify IPN with SSLCommerz too
    const result = await verifySSLPayment(tranId, valId);

    if (
      result === "PAID" ||
      result === "ALREADY_PAID" ||
      result === "REVIEW"
    ) {
      res.status(200).send("IPN processed");
      return;
    }

    res.status(400).send("Payment validation failed");
  } catch (error) {
    console.error("SSLCommerz IPN error:", error);
    res.status(500).send("IPN processing failed");
  }
});
/* PART D: GET /api/payments/:tranId/status */

// Check the payment status of the logged-in customer.
router.get(
  "/:tranId/status",
  verifyAuth,
  async (req: Request, res: Response) => {
    try {
      // Get the logged-in user from authentication middleware.
      const currentUser = (req as AuthRequest).user;

      if (!currentUser) {
        res.status(401).json({
          success: false,
          message: "Unauthorized",
        });
        return;
      }

      // Only customers can check their own payment.
      if (currentUser.role !== "customer") {
        res.status(403).json({
          success: false,
          message: "Only customers can check payment status",
        });
        return;
      }

      // Read transaction ID from the URL.
      const { tranId } = req.params;

      if (!tranId) {
        res.status(400).json({
          success: false,
          message: "Transaction ID is required",
        });
        return;
      }

      // Find payment belonging to this customer.
      const payment = await Payment.findOne({
        tranId,
        customerId: String(currentUser._id),
      });

      if (!payment) {
        res.status(404).json({
          success: false,
          message: "Payment not found",
        });
        return;
      }

      // Get parcel payment information.
      const parcel = await Parcel.findById(payment.parcelId).select(
        "trackingId paymentType paymentStatus status"
      );

      if (!parcel) {
        res.status(404).json({
          success: false,
          message: "Parcel not found",
        });
        return;
      }

      // Return only safe payment information.
      res.status(200).json({
        success: true,
        payment: {
          tranId: payment.tranId,
          amount: payment.amount,
          currency: payment.currency,
          status: payment.status,
          paidAt: payment.paidAt ?? null,
        },
        parcel: {
          trackingId: parcel.trackingId,
          paymentType: parcel.paymentType,
          paymentStatus: parcel.paymentStatus,
          parcelStatus: parcel.status,
        },
      });
    } catch (error) {
      sendError(res, error);
    }
  }
);
export default router;