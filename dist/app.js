import express from "express";
import cors from "cors";
import userRoutes from "./routes/user.js";
const allowedOrigin = (process.env.CLIENT_URL || "http://localhost:3000").replace(/\/$/, "");
// Express Application তৈরি
const app = express();
// Frontend-এর সঙ্গে যোগাযোগের অনুমতি
app.use(cors({
    origin: process.env.CLIENT_URL || "http://localhost:3000",
    credentials: true,
}));
// JSON Data গ্রহণ
app.use(express.json());
// Form Data গ্রহণ
app.use(express.urlencoded({ extended: true }));
// Home Route
app.get("/", (_req, res) => {
    res.status(200).json({
        success: true,
        message: "ParcelPro Server is running!",
    });
});
app.use("/api/users", userRoutes); // <-- ২. নতুন রুট যুক্ত করা
// Export
export default app;
