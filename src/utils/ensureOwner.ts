import User from "../models/User.js"; // path may be different in your project

export async function ensureOwner() {
  const email = process.env.OWNER_EMAIL?.toLowerCase();
  if (!email) return;

  // If an owner already exists, stop. Nobody can steal ownership.
  const existing = await User.findOne({ isOwner: true });
  if (existing) return;

  const user = await User.findOne({ email });
  if (!user) return; // you must register on the website first

  user.role = "admin";
  user.isOwner = true;
  await user.save();
  console.log("Owner set:", email);
}