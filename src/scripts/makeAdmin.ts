
import "dotenv/config";
import mongoose from "mongoose";

import connectDB from "../config/db.js";
import User from "../models/User.js";

async function makeAdmin(): Promise<void> {
  try {
    // 1. Get email from terminal command
    const email = process.argv[2]?.toLowerCase().trim();

    if (!email) {
      throw new Error(
        "Please provide an email address."
      );
    }

    // 2. Connect to MongoDB
    await connectDB();

    console.log("MongoDB connected");

    // 3. Find user and make admin
    const result = await User.updateOne(
      { email },
      {
        $set: {
          role: "admin",
          status: "active",
          branchId: "",
        },
      }
    );

    // 4. Check whether user exists
    if (result.matchedCount === 0) {
      console.log("User not found. Register first!");
      process.exitCode = 1;
      return;
    }

    console.log(`${email} is now an Admin!`);
  } catch (error) {
    console.error("Admin creation failed:", error);
    process.exitCode = 1;
  } finally {
    // 5. Close MongoDB connection
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
      console.log("MongoDB disconnected");
    }
  }
}

makeAdmin();
