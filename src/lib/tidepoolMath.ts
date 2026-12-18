/**
 * Tidepool Protocol affine linear bonding-curve and fee-routing math.
 *
 * Affine curve:
 *   P(s) = P0 + m * s        (launch floor P0 = $1.00, rising gently to $2.00 at target pool)
 *   R(s) = P0 * s + 0.5 * m * s^2   (100% USDC-backed reserve integral)
 *
 * Patronage split on buy:
 *   patronageUsdc = deposit * patronageRate (0%–50%) -> Creator / Funding Goal vault
 *   reserveUsdc   = deposit - patronageUsdc          -> Project Reserve (mints shares)
 *
 * 5% Exit Tax on sell:
 *   95.0% -> Seller (USDC)
 *    4.5% -> Conviction Stakers (90% of fee)
 *    0.5% -> Protocol Treasury (10% of fee; 0% in public-goods mode -> 5.0% to Stakers)
 *    0.0% -> Creator (never profits from panic dumps)
 */

export const LAUNCH_FLOOR_PRICE = 1.0; // $1.00 anti-sniper floor
export const TARGET_CEILING_PRICE = 2.0; // $2.00 at target pool size
export const EXIT_TAX_RATE = 0.05; // 5% exit tax on redemptions

export interface CurvePreset {
  id: "5k" | "50k" | "flat";
  label: string;
  targetReserve: number;
  slope: number;
  maxDisplaySupply: number;
}

/**
 * For an affine curve P(s) = 1 + m*s reaching $2.00 at target supply S_t:
 *   m = 1 / S_t  and  R(S_t) = 1.0 * S_t + 0.5 * (1 / S_t) * S_t^2 = 1.5 * S_t
 *   => S_t = targetReserve / 1.5
 */
export const CURVE_PRESETS: readonly CurvePreset[] = [
  {
    id: "5k",
    label: "$5k Pool ($1→$2)",
    targetReserve: 5000,
    slope: 1.5 / 5000, // 0.0003 per share -> hits $2.00 at 3,333.3 sh
    maxDisplaySupply: 3333.33,
  },
  {
    id: "50k",
    label: "$50k Pool ($1→$2)",
    targetReserve: 50000,
    slope: 1.5 / 50000,
    maxDisplaySupply: 33333.33,
  },
  {
    id: "flat",
    label: "Flat $1.00 No-Loss",
    targetReserve: 5000,
    slope: 0,
    maxDisplaySupply: 5000,
  },
] as const;

export function affineSpotPrice(supply: number, slope: number): number {
  return LAUNCH_FLOOR_PRICE + slope * Math.max(0, supply);
}

export function affineReserve(supply: number, slope: number): number {
  const s = Math.max(0, supply);
  return LAUNCH_FLOOR_PRICE * s + 0.5 * slope * s * s;
}

export interface BuyQuote {
  depositUsdc: number;
  patronageUsdc: number;
  toReserveUsdc: number;
  sharesMinted: number;
  avgPricePerShare: number;
  spotBefore: number;
  spotAfter: number;
}

export function quoteAffineBuy(
  supply: number,
  depositUsdc: number,
  patronageRate: number,
  slope: number,
): BuyQuote {
  const safeDeposit = Math.max(0, depositUsdc);
  const clampedRate = Math.max(0, Math.min(0.5, patronageRate));
  const patronageUsdc = safeDeposit * clampedRate;
  const toReserveUsdc = safeDeposit - patronageUsdc;
  const spotBefore = affineSpotPrice(supply, slope);

  let sharesMinted = 0;
  if (toReserveUsdc > 0) {
    if (slope <= 0) {
      sharesMinted = toReserveUsdc / LAUNCH_FLOOR_PRICE;
    } else {
      const disc = spotBefore * spotBefore + 2 * slope * toReserveUsdc;
      sharesMinted = (-spotBefore + Math.sqrt(disc)) / slope;
    }
  }

  const spotAfter = affineSpotPrice(supply + sharesMinted, slope);
  const avgPricePerShare = sharesMinted > 0 ? toReserveUsdc / sharesMinted : spotBefore;

  return {
    depositUsdc: safeDeposit,
    patronageUsdc,
    toReserveUsdc,
    sharesMinted,
    avgPricePerShare,
    spotBefore,
    spotAfter,
  };
}

export interface SellQuote {
  sharesBurned: number;
  grossFromReserve: number;
  sellerReceivesUsdc: number;
  totalFeeUsdc: number;
  toStakersUsdc: number;
  toTreasuryUsdc: number;
  toCreatorUsdc: number;
  spotBefore: number;
  spotAfter: number;
}

export function quoteAffineSell(
  supply: number,
  reserve: number,
  sharesToSell: number,
  slope: number,
  publicGoodsMode = false,
): SellQuote {
  const ds = Math.max(0, Math.min(supply, sharesToSell));
  const spotBefore = affineSpotPrice(supply, slope);
  const rawGross = ds > 0 ? spotBefore * ds - 0.5 * slope * ds * ds : 0;
  const grossFromReserve = Math.min(Math.max(0, rawGross), Math.max(0, reserve));

  const totalFeeUsdc = grossFromReserve * EXIT_TAX_RATE;
  const sellerReceivesUsdc = grossFromReserve - totalFeeUsdc;
  const toTreasuryUsdc = publicGoodsMode ? 0 : totalFeeUsdc * 0.1; // 0.5% of gross (10% of 5% fee)
  const toStakersUsdc = totalFeeUsdc - toTreasuryUsdc; // 4.5% of gross (90% of fee) or 5.0% in public goods
  const toCreatorUsdc = 0; // 0.0% — creators never profit from panic dumps
  const spotAfter = affineSpotPrice(Math.max(0, supply - ds), slope);

  return {
    sharesBurned: ds,
    grossFromReserve,
    sellerReceivesUsdc,
    totalFeeUsdc,
    toStakersUsdc,
    toTreasuryUsdc,
    toCreatorUsdc,
    spotBefore,
    spotAfter,
  };
}

export function formatUsdc(amount: number, decimals = 2): string {
  return `$${amount.toLocaleString("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

export function formatShareCount(shares: number, decimals = 1): string {
  return shares.toLocaleString("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}
