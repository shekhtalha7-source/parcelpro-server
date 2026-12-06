import "dotenv/config";
import app from "./app.js";
import connectDB from "./config/db.js";
// Server Port
const PORT = process.env.PORT || 8000;
// প্রথমে Database Connect
connectDB().then(() => {
    // Database Connected হলে Server Start
    app.listen(PORT, () => {
        console.log(`Server running on http://localhost:${PORT}`);
    });
});
