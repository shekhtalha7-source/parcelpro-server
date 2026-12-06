import mongoose, { Schema, Document } from "mongoose";

export interface IPricingConfig extends Document {
  key: string;
  dhakaBase: number;   // Dhaka <-> Dhaka, up to 1 kg
  otherBase: number;   // everything else, up to 1 kg
  extraPerKg: number;  // each extra kg (started kg counts)
}

const pricingSchema = new Schema<IPricingConfig>(
  {
    key: { type: String, required: true, unique: true, default: "default" }, // only ONE document ever
    dhakaBase: { type: Number, required: true, default: 60, min: 0 },
    otherBase: { type: Number, required: true, default: 120, min: 0 },
    extraPerKg: { type: Number, required: true, default: 20, min: 0 },
  },
  { timestamps: true }
);

const PricingConfig =
  mongoose.models.PricingConfig || mongoose.model<IPricingConfig>("PricingConfig", pricingSchema);

// Get the rates. If none exist yet, create them with the defaults (60 / 120 / 20).
export async function getRates() {
  const doc = await PricingConfig.findOneAndUpdate(
    { key: "default" },
    { $setOnInsert: { key: "default" } }, // defaults from the schema fill the rest
    { upsert: true, new: true, setDefaultsOnInsert: true }
  ).lean();
  return { dhakaBase: doc!.dhakaBase, otherBase: doc!.otherBase, extraPerKg: doc!.extraPerKg };
}

export default PricingConfig;