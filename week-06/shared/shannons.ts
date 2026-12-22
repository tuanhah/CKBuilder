/**
 * Exact integer helpers for CKB <-> shannons <-> 0x-prefixed hex.
 * 1 CKB = 100,000,000 shannons (10^8). Never uses floating-point arithmetic.
 */

export const SHANNONS_PER_CKB = 100_000_000n;

export function ckbToShannons(ckb: string | number | bigint): bigint {
  if (typeof ckb === "bigint") {
    if (ckb < 0n) throw new Error("CKB amount must be non-negative");
    return ckb * SHANNONS_PER_CKB;
  }
  const str = String(ckb).trim();
  if (!/^\d+(\.\d{1,8})?$/.test(str)) {
    throw new Error(`Invalid CKB amount: "${str}"`);
  }
  const [whole, frac = ""] = str.split(".");
  const paddedFrac = frac.padEnd(8, "0");
  return BigInt(whole) * SHANNONS_PER_CKB + BigInt(paddedFrac);
}

export function shannonsToCkb(shannons: bigint): string {
  const neg = shannons < 0n;
  const abs = neg ? -shannons : shannons;
  const whole = abs / SHANNONS_PER_CKB;
  const frac = (abs % SHANNONS_PER_CKB).toString().padStart(8, "0").replace(/0+$/, "");
  const sign = neg ? "-" : "";
  return frac.length > 0 ? `${sign}${whole}.${frac}` : `${sign}${whole}`;
}

export function toHexQuantity(value: bigint | number): `0x${string}` {
  const n = typeof value === "bigint" ? value : BigInt(value);
  if (n < 0n) throw new Error(`Hex quantity must be non-negative: ${n}`);
  return `0x${n.toString(16)}`;
}

export function fromHexQuantity(hex: string | undefined | null): bigint {
  if (!hex || hex === "0x") return 0n;
  return BigInt(hex);
}
