import "dotenv/config";
import mongoose from "mongoose";
import connectDB from "../config/db.js";
import User from "../models/User.js";

async function main() {
  const email = process.argv[2]; // the email you type after the command
  if (!email) {
    console.log("Usage: npx tsx src/scripts/makeAdmin.ts you@example.com");
    process.exit(1);
  }
  await connectDB();
  const result = await User.updateOne(
    { email: email.toLowerCase() }, // find this user
    { $set: { role: "admin", status: "active" } } // make admin + active
  );
  console.log(result.matchedCount ? `✅ ${email} is now admin` : `❌ No user with ${email}. Register first!`);
  await mongoose.disconnect();
}
main();