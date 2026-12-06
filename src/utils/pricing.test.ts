import test from "node:test";
import assert from "node:assert/strict";
import { calculateFee } from "./pricing.js";

const rates = { dhakaBase: 60, otherBase: 120, extraPerKg: 20 };

test("1 kg Dhaka only = 60", () => assert.equal(calculateFee(1, "Dhaka", "Dhaka", rates).total, 60));
test("1 kg outside Dhaka = 120", () => assert.equal(calculateFee(1, "Dhaka", "Sylhet", rates).total, 120));
test("1.2 kg Dhaka only = 80", () => assert.equal(calculateFee(1.2, "Dhaka", "Dhaka", rates).total, 80)); // ceil=2, extra=1
test("2.5 kg outside = 160", () => assert.equal(calculateFee(2.5, "Dhaka", "Khulna", rates).total, 160)); // ceil=3, extra=2
test("one side Dhaka, other not = outside price", () => assert.equal(calculateFee(1, "Sylhet", "Dhaka", rates).total, 120));
test("0 kg is rejected", () => assert.throws(() => calculateFee(0, "Dhaka", "Dhaka", rates)));