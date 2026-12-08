import "dotenv/config"; // .env ফাইল আগে লোড
import mongoose from "mongoose";
import connectDB from "../config/db.js";
import Branch from "../models/Branch.js";
import { getRates } from "../models/PricingConfig.js"; // ✅ নতুন: ওপরে import-এর সাথে

const BRANCHES = [
  { code: "DHK-01", name: "Dhaka Motijheel", division: "Dhaka", district: "Dhaka", area: "Motijheel", address: "Motijheel C/A, Dhaka", lat: 23.7335, lng: 90.4172 },
  { code: "DHK-02", name: "Dhaka Uttara", division: "Dhaka", district: "Dhaka", area: "Uttara", address: "Sector 7, Uttara, Dhaka", lat: 23.8759, lng: 90.3795 },
  { code: "CTG-01", name: "Chattogram Agrabad", division: "Chattogram", district: "Chattogram", area: "Agrabad", address: "Agrabad C/A, Chattogram", lat: 22.3249, lng: 91.812 },
  { code: "SYL-01", name: "Sylhet Zindabazar", division: "Sylhet", district: "Sylhet", area: "Zindabazar", address: "Zindabazar, Sylhet", lat: 24.8949, lng: 91.8687 },
  { code: "RAJ-01", name: "Rajshahi Shaheb Bazar", division: "Rajshahi", district: "Rajshahi", area: "Shaheb Bazar", address: "Shaheb Bazar, Rajshahi", lat: 24.3745, lng: 88.6042 },
  { code: "KHL-01", name: "Khulna Sonadanga", division: "Khulna", district: "Khulna", area: "Sonadanga", address: "Sonadanga, Khulna", lat: 22.8456, lng: 89.5403 },
  { code: "BAR-01", name: "Barishal Sadar", division: "Barishal", district: "Barishal", area: "Sadar", address: "Band Road, Barishal", lat: 22.701, lng: 90.3535 },
  { code: "RNG-01", name: "Rangpur Sadar", division: "Rangpur", district: "Rangpur", area: "Sadar", address: "Station Road, Rangpur", lat: 25.7439, lng: 89.2752 },
  { code: "MYM-01", name: "Mymensingh Sadar", division: "Mymensingh", district: "Mymensingh", area: "Sadar", address: "Ganginarpar, Mymensingh", lat: 24.7471, lng: 90.4203 },
  { code: "CML-01", name: "Cumilla Kandirpar", division: "Chattogram", district: "Cumilla", area: "Kandirpar", address: "Kandirpar, Cumilla", lat: 23.4607, lng: 91.1809 },
];

async function main() {
  await connectDB(); // ১) database খোলো

  for (const b of BRANCHES) {
    // ২) প্রতিটা branch যোগ করো, কিন্তু code আগে থাকলে আবার করবে না
    await Branch.updateOne({ code: b.code }, { $setOnInsert: b }, { upsert: true });
  }
  console.log(`✅ ${BRANCHES.length} branches ready`);

  await getRates(); // ✅ নতুন: দামের তালিকা (60 / 120 / 20) না থাকলে বানাও
  console.log("✅ pricing ready");

  await mongoose.disconnect(); // ৩) সংযোগ বন্ধ করো, নইলে script শেষ হয় না
}
main();