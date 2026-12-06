export interface Rates { dhakaBase: number; otherBase: number; extraPerKg: number }

export interface FeeResult {
  isDhakaOnly: boolean;
  base: number;
  chargeableKg: number; // weight rounded UP to a whole kg
  extraKg: number;
  extraCharge: number;
  total: number;
}

const isDhaka = (district: string) => district.trim().toLowerCase() === "dhaka";

export function calculateFee(
  weightKg: number,
  originDistrict: string,
  destinationDistrict: string,
  rates: Rates
): FeeResult {
  if (!Number.isFinite(weightKg) || weightKg <= 0) throw new Error("Weight must be greater than 0");

  const isDhakaOnly = isDhaka(originDistrict) && isDhaka(destinationDistrict);
  const base = isDhakaOnly ? rates.dhakaBase : rates.otherBase;

  const chargeableKg = Math.ceil(weightKg);             // 1.2 kg -> 2 kg (started kg counts)
  const extraKg = Math.max(0, chargeableKg - 1);        // first kg is inside the base price
  const extraCharge = extraKg * rates.extraPerKg;

  return { isDhakaOnly, base, chargeableKg, extraKg, extraCharge, total: base + extraCharge };
}