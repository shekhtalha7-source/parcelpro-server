
import mongoose, { Schema, Document, Types } from "mongoose";

// Payment status options
export type PaymentStatus =
  | "INITIATED"
  | "PAID"
  | "FAILED"
  | "CANCELLED";

// Payment document structure
export interface IPayment extends Document {
  parcelId: Types.ObjectId;
  customerId: string;
  amount: number;
  currency: string;
  tranId: string;
  status: PaymentStatus;

  valId?: string;
  bankTranId?: string;
  gatewayStatus?: string;
  rawResponse?: unknown;
  sessionkey?: string;

  createdAt: Date;
  paidAt?: Date;
}

// Payment Schema
const paymentSchema = new Schema<IPayment>(
  {
    parcelId: {
      type: Schema.Types.ObjectId,
      ref: "Parcel",
      required: true,
      index: true,
    },

    customerId: {
      type: String,
      required: true,
      index: true,
    },

    amount: {
      type: Number,
      required: true,
      min: 0,
    },

    currency: {
      type: String,
      required: true,
      default: "BDT",
    },

    tranId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },

    status: {
      type: String,
      enum: ["INITIATED", "PAID", "FAILED", "CANCELLED"],
      default: "INITIATED",
      index: true,
    },

    valId: {
      type: String,
    },

    bankTranId: {
      type: String,
    },

    gatewayStatus: {
      type: String,
    },

    rawResponse: {
      type: Schema.Types.Mixed,
    },

    sessionkey: {
      type: String,
    },

    paidAt: {
      type: Date,
    },
  },
  {
    timestamps: {
      createdAt: true,
      updatedAt: false,
    },
  }
);

// Create Payment Model
const Payment =
  mongoose.models.Payment ||
  mongoose.model<IPayment>("Payment", paymentSchema);

export default Payment;
