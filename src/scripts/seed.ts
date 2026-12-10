
import "dotenv/config";
import mongoose from "mongoose";

import Branch from "../models/Branch.js";
import PricingConfig from "../models/PricingConfig.js";

// Initial branch data
const branches = [
  {
    code: "DHK-01",
    name: "Dhaka Main Branch",
    division: "Dhaka",
    district: "Dhaka",
    area: "Motijheel",
    address: "Motijheel, Dhaka",
    isActive: true,
  },
  {
    code: "DHK-02",
    name: "Uttara Branch",
    division: "Dhaka",
    district: "Dhaka",
    area: "Uttara",
    address: "Uttara, Dhaka",
    isActive: true,
  },
  {
    code: "CTG-01",
    name: "Chattogram Branch",
    division: "Chattogram",
    district: "Chattogram",
    area: "Agrabad",
    address: "Agrabad, Chattogram",
    isActive: true,
  },
  {
    code: "KHL-01",
    name: "Khulna Branch",
    division: "Khulna",
    district: "Khulna",
    area: "Sonadanga",
    address: "Sonadanga, Khulna",
    isActive: true,
  },
  {
    code: "RAJ-01",
    name: "Rajshahi Branch",
    division: "Rajshahi",
    district: "Rajshahi",
    area: "Boalia",
    address: "Boalia, Rajshahi",
    isActive: true,
  },
];

// Main seed function
async function seed() {
  try {
    // Check MongoDB environment variable
    const mongoUri = process.env.MONGODB_URI;

    if (!mongoUri) {
      throw new Error("MONGODB_URI missing in .env");
    }

    // Connect MongoDB
    await mongoose.connect(mongoUri);

    console.log("MongoDB connected");

    // Insert branches without duplicating existing codes
    for (const branch of branches) {
      await Branch.updateOne(
        { code: branch.code },
        { $setOnInsert: branch },
        { upsert: true }
      );
    }

    console.log(`${branches.length} branches seeded`);

    // Create default pricing if it does not exist
    await PricingConfig.findOneAndUpdate(
      { key: "default" },
      { $setOnInsert: { key: "default" } },
      {
        upsert: true,
        new: true,
        setDefaultsOnInsert: true,
      }
    );

    console.log("Pricing seeded");
    console.log("Seed completed successfully");
  } catch (error) {
    console.error("Seed failed:", error);
    process.exitCode = 1;
  } finally {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
  }
}

seed();
