import { Response } from "express";
import { ZodError } from "zod";

// One place that turns any error into a clean JSON answer
export function sendError(res: Response, err: unknown): void {
  if (err instanceof ZodError) {
    const first = err.issues[0]; // show only the first problem (simple for users)
    res.status(400).json({ success: false, message: `${first.path.join(".") || "input"}: ${first.message}` });
    return;
  }
  if ((err as { code?: number })?.code === 11000) {
    // 11000 = MongoDB's "duplicate key" error (e.g. same branch code twice)
    res.status(409).json({ success: false, message: "This value already exists (duplicate)" });
    return;
  }
  console.error(err); // real error only in the terminal, never shown to users
  res.status(500).json({ success: false, message: "Server error" });
}