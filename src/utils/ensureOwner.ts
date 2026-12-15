import User from "../models/User.js";

let ownerChecked = false;

export async function ensureOwner(): Promise<void> {
  if (ownerChecked) return;

  const email = process.env.OWNER_EMAIL?.trim().toLowerCase();
  if (!email) return;

  // If an owner already exists, stop. Nobody can steal ownership.
  const existingOwner = await User.findOne({ isOwner: true });
  if (existingOwner) {
    ownerChecked = true;
    return;
  }

  // The owner must register on the website first
  const user = await User.findOne({ email });
  if (!user) return;

  user.role = "admin";
  user.isOwner = true;
  await user.save();

  ownerChecked = true;
  console.log("Owner set:", email);
}