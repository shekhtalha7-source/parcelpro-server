import User from "../models/User.js";

let ownerChecked = false;

export async function ensureOwner(): Promise<void> {
  if (ownerChecked) return;

  const email = process.env.OWNER_EMAIL?.trim().toLowerCase();
  console.log("[ensureOwner] OWNER_EMAIL =", email || "NOT SET");
  if (!email) return;

  const existingOwner = await User.findOne({ isOwner: true });
  if (existingOwner) {
    console.log("[ensureOwner] Owner already exists:", existingOwner.email);
    ownerChecked = true;
    return;
  }

  const user = await User.findOne({ email });
  if (!user) {
    console.log("[ensureOwner] No user found with this email. Register first.");
    return;
  }

  user.role = "admin";
  user.isOwner = true;
  await user.save();

  ownerChecked = true;
  console.log("Owner set:", email);
}