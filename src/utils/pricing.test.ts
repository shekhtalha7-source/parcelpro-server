
// Step 1: Import testing tools from Vitest
import { describe, it, expect } from "vitest";

// Step 2: Import our delivery fee calculator
import { calculateFee } from "./pricing.js";

// Step 3: Set up delivery rates for testing
const rates = {
  dhakaBase: 60,
  otherBase: 120,
  extraPerKg: 20
};

// Step 4: Group all delivery fee tests
describe("calculateFee", () => {

  // Test 1: Dhaka to Dhaka, 1 kg
  it("should charge 60 taka for Dhaka to Dhaka 1 kg", () => {
    const result = calculateFee(1, "Dhaka", "Dhaka", rates);

    expect(result.total).toBe(60);
  });

  // Test 2: Dhaka to Sylhet, 1.2 kg
  it("should charge 140 taka for Dhaka to Sylhet 1.2 kg", () => {
    const result = calculateFee(1.2, "Dhaka", "Sylhet", rates);

    expect(result.total).toBe(140);
  });

  // Test 3: Dhaka to Sylhet, 2.5 kg
  it("should charge 160 taka for Dhaka to Sylhet 2.5 kg", () => {
    const result = calculateFee(2.5, "Dhaka", "Sylhet", rates);

    expect(result.total).toBe(160);
  });

  // Test 4: Sylhet to Khulna, 1 kg
  it("should charge 120 taka for Sylhet to Khulna 1 kg", () => {
    const result = calculateFee(1, "Sylhet", "Khulna", rates);

    expect(result.total).toBe(120);
  });

  // Test 5: Zero weight should return an error
  it("should reject zero weight", () => {
    expect(() => {
      calculateFee(0, "Dhaka", "Sylhet", rates);
    }).toThrow("Weight must be greater than 0");
  });

});
