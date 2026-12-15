
import "dotenv/config";
import { ensureOwner } from "./utils/ensureOwner.js";
import app from "./app.js";
import connectDB from "./config/db.js";

// Server Port
const PORT = process.env.PORT || 8000;

// প্রথমে Database Connect
connectDB().then(async() => {

  //  after the database connects:
await ensureOwner();

  // Database Connected হলে Server Start
  app.listen(PORT, () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });

});
