
import express, { Application, Request, Response } from "express";
import cors from "cors";
import userRoutes from "./routes/user.js";
import branchRoute from "./routes/branch.js";
import adminRoutes from "./routes/admin.js";
import publicRoutes from "./routes/public.js"
import parcelRoutes from "./routes/parcel.js"; 

// Express Application তৈরি
const app: Application = express();

// Frontend-এর সঙ্গে যোগাযোগের অনুমতি
const allowedOrigin = (
  process.env.CLIENT_URL || "http://localhost:3000"
).replace(/\/$/, "");

app.use(cors({
  origin: allowedOrigin,
  credentials: true
}));

// JSON Data গ্রহণ
app.use(express.json());

// Form Data গ্রহণ
app.use(express.urlencoded({ extended: true }));

// Home Route
app.get("/", (_req: Request, res: Response) => {
  res.status(200).json({
    success: true,
    message: "ParcelPro Server is running!",
  });
});


app.use("/api/users", userRoutes); // <-- ২. নতুন রুট যুক্ত করা
app.use("/api/branches", branchRoute); // public list
app.use("/api/admin", adminRoutes);     // admin only (protected inside the file)
app.use("/api/public", publicRoutes);
app.use("/api/parcels", parcelRoutes);   

// Export
export default app;
