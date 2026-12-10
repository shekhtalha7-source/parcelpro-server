
import mongoose, { Schema, Document } from "mongoose";

// Pricing configuration structure
export interface IPricingConfig extends Document {
  key: string;
  dhakaBase: number;
  otherBase: number;
  extraPerKg: number;
}

// Pricing Schema
const pricingSchema = new Schema<IPricingConfig>(
  {
    key: {
      type: String,
      required: true,
      unique: true,
      default: "default",
    },

    dhakaBase: {
      type: Number,
      required: true,
      default: 60,
      min: 0,
    },

    otherBase: {
      type: Number,
      required: true,
      default: 120,
      min: 0,
    },

    extraPerKg: {
      type: Number,
      required: true,
      default: 20,
      min: 0,
    },
  },
  { timestamps: true }
);

// Create Pricing Model
const PricingConfig =
  mongoose.models.PricingConfig ||
  mongoose.model<IPricingConfig>("PricingConfig", pricingSchema);

// Get pricing rates. Create default rates if none exist.
export async function getRates() {
  const doc = await PricingConfig.findOneAndUpdate(
    { key: "default" },
    { $setOnInsert: { key: "default" } },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  ).lean();

  return {
    dhakaBase: doc!.dhakaBase,
    otherBase: doc!.otherBase,
    extraPerKg: doc!.extraPerKg,
  };
}

export default PricingConfig;
