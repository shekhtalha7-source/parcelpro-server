import express, { Application, Request, Response, NextFunction } from "express";
import cors from "cors";
import connectDB from "./config/db.js";
import userRoutes from "./routes/user.js";
import branchRoute from "./routes/branch.js";
import adminRoutes from "./routes/admin.js";
import publicRoutes from "./routes/public.js";
import parcelRoutes from "./routes/parcel.js";
import operatorParcelRoutes from "./routes/operatorParcel.js";
import ownerRouter from "./routes/owner.js";
import  paymentRoutes from "./routes/payment.js";


// Express Application তৈরি
const app: Application = express();

// Frontend-এর সঙ্গে যোগাযোগের অনুমতি
const allowedOrigins = [
  "http://localhost:3000",
  "https://parcelpro-client-five.vercel.app",
  process.env.CLIENT_URL?.replace(/\/$/, ""),
].filter((origin): origin is string => Boolean(origin));

app.use(
  cors({
    origin: allowedOrigins,
    credentials: true,
  })
);

// JSON Data গ্রহণ
app.use(express.json());

// Form Data গ্রহণ
app.use(express.urlencoded({ extended: true }));

// প্রতিটি API রিকোয়েস্টের আগে ডাটাবেজ কানেক্ট নিশ্চিত করা (Vercel-এর জন্য জরুরি)
app.use(async (_req: Request, res: Response, next: NextFunction) => {
  try {
    await connectDB();
    next();
  } catch (error) {
    console.error("DB middleware error:", error);
    res.status(500).json({ success: false, message: "Database connection failed" });
  }
});

// Home Route
app.get("/", (_req: Request, res: Response) => {
  res.status(200).json({
    success: true,
    message: "ParcelPro Server is running!",
  });
});

app.use("/api/users", userRoutes);
app.use("/api/branches", branchRoute);
app.use("/api/admin", adminRoutes);
app.use("/api/public", publicRoutes);
app.use("/api/parcels", parcelRoutes);
app.use("/api/operator/parcels", operatorParcelRoutes);
app.use("/api/owner", ownerRouter);
app.use("/api/payments", paymentRoutes);
// Export
export default app;