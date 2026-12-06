import { randomBytes } from "node:crypto";

// No 0/O/1/I so people do not mix them up when reading an ID over the phone
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

// Example: PP-20261206-8F3K2Q
export function generateTrackingId(): string {
  const d = new Date();
  const date = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
  const bytes = randomBytes(6);
  let code = "";
  for (let i = 0; i < 6; i++) code += ALPHABET[bytes[i] % ALPHABET.length];
  return `PP-${date}-${code}`;
}