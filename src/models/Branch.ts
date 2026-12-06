import mongoose, { Schema, Document } from "mongoose";

// What one branch looks like (TypeScript shape)
export interface IBranch extends Document {
  code: string; name: string; division: string; district: string;
  area?: string; address?: string; lat?: number; lng?: number; isActive: boolean;
}

const branchSchema = new Schema<IBranch>(
  {
    code: { type: String, required: true, unique: true, uppercase: true, trim: true }, // unique = no two branches with the same code
    name: { type: String, required: true, trim: true },
    division: { type: String, required: true }, // 8 divisions of Bangladesh
    district: { type: String, required: true }, // 64 districts ("Dhaka" matters for pricing later)
    area: { type: String, default: "" },
    address: { type: String, default: "" },
    lat: { type: Number }, // for a map later
    lng: { type: Number },
    isActive: { type: Boolean, default: true }, // only active branches can be used for new bookings
  },
  { timestamps: true } // createdAt and updatedAt saved automatically
);

// "mongoose.models.Branch ||" avoids creating the model twice when the server reloads
const Branch = mongoose.models.Branch || mongoose.model<IBranch>("Branch", branchSchema);
export default Branch;