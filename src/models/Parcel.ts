import mongoose, { Schema, Document, Types } from "mongoose";

export const PARCEL_STATUSES = [
  "BOOKED",
  "RECEIVED_AT_ORIGIN",
  "IN_TRANSIT",
  "RECEIVED_AT_DESTINATION",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
  "FAILED",
  "CANCELLED",
] as const;
export type ParcelStatus = (typeof PARCEL_STATUSES)[number];

export interface IParcel extends Document {
  trackingId: string;
  customerId: string; // Better Auth user ids are strings in our setup (see note below)
  originBranchId: Types.ObjectId;
  destinationBranchId: Types.ObjectId;
  currentBranchId: Types.ObjectId;
  sender: { name: string; phone: string; address: string ; city: string; };
  receiver: { name: string; phone: string; address: string; area?: string };
  weightKg: number;
  description?: string;
  paymentType: "PREPAID" | "COD";
  deliveryCharge: number;
  codProductAmount: number;
  codAmountDue: number;
  codCollectedAmount?: number;
  codCollectedAt?: Date;
  codCollectedBy?: string;
  paymentStatus: "UNPAID" | "PAID" | "COD_PENDING" | "COD_COLLECTED";
  status: ParcelStatus;
  failedReason?: string;
  attemptCount: number;
  estimatedDeliveryDate?: Date;
}

const person = {
  name: { type: String, required: true, trim: true },
  phone: { type: String, required: true, trim: true },
  address: { type: String, required: true, trim: true },
  
};

const parcelSchema = new Schema<IParcel>(
  {
    trackingId: { type: String, required: true, unique: true },
    customerId: { type: String, required: true, index: true },
    originBranchId: { type: Schema.Types.ObjectId, ref: "Branch", required: true, index: true },
    destinationBranchId: { type: Schema.Types.ObjectId, ref: "Branch", required: true, index: true },
    currentBranchId: { type: Schema.Types.ObjectId, ref: "Branch", required: true, index: true },
    sender: {...person, city: { type: String, required: true, trim: true }}, // private: never shown publicly
    receiver: { ...person, area: { type: String, default: "" } },
    weightKg: { type: Number, required: true, min: 0.01 },
    description: { type: String, default: "" },
    paymentType: { type: String, enum: ["PREPAID", "COD"], required: true },
    deliveryCharge: { type: Number, required: true, min: 0 }, // calculated by the SERVER, never trusted from the client
    codProductAmount: { type: Number, default: 0, min: 0 },
    codAmountDue: { type: Number, default: 0, min: 0 }, // COD: charge + product amount
    codCollectedAmount: { type: Number },
    codCollectedAt: { type: Date },
    codCollectedBy: { type: String },
    paymentStatus: { type: String, enum: ["UNPAID", "PAID", "COD_PENDING", "COD_COLLECTED"], required: true },
    status: { type: String, enum: PARCEL_STATUSES, default: "BOOKED", index: true },
    failedReason: { type: String },
    attemptCount: { type: Number, default: 0 },
    estimatedDeliveryDate: { type: Date },
  },  
  { timestamps: true }
);

const Parcel = mongoose.models.Parcel || mongoose.model<IParcel>("Parcel", parcelSchema);
export default Parcel;