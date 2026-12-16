import User from "../models/User.js";

let ownerChecked = false;

export async function ensureOwner(): Promise<void> {
  if (ownerChecked) return;

  const email = process.env.OWNER_EMAIL?.trim().toLowerCase();
  console.log("[ensureOwner] OWNER_EMAIL =", email || "NOT SET");
  if (!email) return;

  const user = await User.findOne({ email });
  if (!user) {
    console.log("[ensureOwner] No user found with this email.");
    return;
  }

  if (user.isOwner && user.role === "admin") {
    console.log("[ensureOwner] Already owner.");
    ownerChecked = true;
    return;
  }

  await User.updateMany(
    { isOwner: true, _id: { $ne: user._id } },
    { $set: { isOwner: false } }
  );

  user.role = "admin";
  user.isOwner = true;
  await user.save();

  ownerChecked = true;
  console.log("Owner set:", email);
}