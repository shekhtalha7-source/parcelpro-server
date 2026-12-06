import mongoose, { Schema, Document } from "mongoose";

// ১. ইউজারের পদবি ও অবস্থা কী কী হতে পারবে তার তালিকা (TypeScript Rule)
export type UserRole = "customer" | "operator" | "admin";
export type UserStatus = "active" | "suspended" | "deactivated";

// ২. একজন ইউজারের ভেতরে কী কী তথ্য থাকবে তার নকশা (Interface)
export interface IUser extends Document {
  name: string;
  email: string;
  phone?: string;
  role: UserRole;
  status: UserStatus;
  branchId?: string;
}

// ৩. ডাটাবেজের নিয়মকানুন (Mongoose Schema)
const userSchema = new Schema<IUser>(
  {
    name: { type: String, required: true },
    email: { type: String, required: true, unique: true },
    phone: { type: String, default: "" },
    role: {
      type: String,
      enum: ["customer", "operator", "admin"],
      default: "customer",
    },
    status: {
      type: String,
      enum: ["active", "suspended", "deactivated"],
      default: "active",
    },
    branchId: { type: String, default: "" },
  },
  {
    collection: "user", // Better Auth-এর তৈরি করা 'user' কালেকশনের সাথে মিল
    strict: false,      // বাড়তি কোনো ফিল্ড থাকলেও যেন এরর না দেয়
    timestamps: true,   // কবে তৈরি ও আপডেট হয়েছে তার সময় অটো সেভ হবে
  }
);

const User = mongoose.models.User || mongoose.model<IUser>("User", userSchema);
export default User;