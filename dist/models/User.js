import mongoose, { Schema } from "mongoose";
// ৩. ডাটাবেজের নিয়মকানুন (Mongoose Schema)
const userSchema = new Schema({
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
}, {
    collection: "user", // Better Auth-এর তৈরি করা 'user' কালেকশনের সাথে মিল
    strict: false, // বাড়তি কোনো ফিল্ড থাকলেও যেন এরর না দেয়
    timestamps: true, // কবে তৈরি ও আপডেট হয়েছে তার সময় অটো সেভ হবে
});
const User = mongoose.models.User || mongoose.model("User", userSchema);
export default User;
