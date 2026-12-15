
import mongoose, { Schema, Document } from "mongoose";

// User roles
export type UserRole = "customer" | "operator" | "admin";
export type UserStatus = "active" | "suspended" | "deactivated";

// User structure
export interface IUser extends Document {
  name: string;
  email: string;
  phone?: string;
  role: UserRole;
  status: UserStatus;
  branchId?: string;
    isOwner: boolean;
}

// User schema
const userSchema = new Schema<IUser>(
  {
    name: { type: String, required: true },

    email: { type: String, required: true },

    phone: { type: String, default: "" },

    role: {
      type: String,
      enum: ["customer", "operator", "admin"],
      default: "customer",
    },
    isOwner: { type: Boolean, default: false },   

    status: {
      type: String,
      enum: ["active", "suspended", "deactivated"],
      default: "active",
    },

    branchId: {
      type: String,
      default: "",
    },
  },
  {
    collection: "user",
    strict: false,
    timestamps: false,
    autoIndex: false,
  }
);

const User =
  mongoose.models.User || mongoose.model<IUser>("User", userSchema);

export default User;
