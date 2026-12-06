import mongoose from "mongoose";
// Database connect function
const connectDB = async () => {
    if (mongoose.connection.readyState === 1) {
        return;
    }
    try {
        // .env থেকে MongoDB URL নেওয়া
        const uri = process.env.MONGODB_URI;
        // URL না থাকলে Error দেখাবে
        if (!uri) {
            throw new Error("MONGODB_URI is missing in .env");
        }
        // MongoDB-এর সঙ্গে Connection তৈরি
        const conn = await mongoose.connect(uri);
        console.log(`MongoDB Connected: ${conn.connection.host}`);
    }
    catch (error) {
        console.error("Database Error:", error);
        process.exit(1);
    }
};
// অন্য ফাইলে ব্যবহার করার জন্য Export
export default connectDB;
