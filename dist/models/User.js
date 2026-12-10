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
}, 
// models/User.ts — change only the options part (2nd argument of new Schema)
{
    collection: "user", // Better Auth owns this collection
    strict: false, // allow fields we did not list
    timestamps: false, // Better Auth already manages createdAt/updatedAt
    autoIndex: false, // do NOT let Mongoose create/change indexes here
}
// and in the email field remove "unique: true":  email: { type: String, required: true },
);
const User = mongoose.models.User || mongoose.model("User", userSchema);
export default User;
