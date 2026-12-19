/**
 * v86: THE ONE PLACE for every price and exchange rate. Change a number here and the whole game follows
 * (shop cards, hero unlock, revive, mystery box, exchange texts).
 *
 * Money: coins (common) -> gold bars (rare) -> diamonds (rarest). Buying a higher currency is always dearer than selling it back,
 * so nobody can make money by going round in circles.
 */
export const ECON = {
  // ---- exchange (both ways)
  coinsPerGold: 5000, // pay 5000 coins -> get 1 gold
  goldSellCoins: 2000, // give 1 gold -> get 2000 coins
  goldPerDiamond: 20, // pay 20 gold -> get 1 diamond (= 100,000 coins)
  diamondSellGold: 10, // give 1 diamond -> get 10 gold
  // ---- price multipliers on the old (v84) prices
  coinMul: 5, // everything that is paid in coins
  goldMul: 3, // everything that is paid in gold bars
  // ---- diamonds
  mapCityDiamonds: 10, // New City map
  // ---- mystery box
  boxCost: 1250, // coins
} as const;

/** old coin price -> new coin price */
export const coin = (n: number) => n * ECON.coinMul;
/** old gold price -> new gold price */
export const gold = (n: number) => n * ECON.goldMul;

/** 1234 -> "1,234"; 12,345 -> "12.3K"; 1,234,567 -> "1.23M" (so the wallet chips never overflow) */
export function fmt(n: number): string {
  if (n >= 1e6) return `${(n / 1e6).toFixed(n >= 1e7 ? 1 : 2).replace(/\.?0+$/, '')}M`;
  if (n >= 1e4) return `${(n / 1e3).toFixed(n >= 1e5 ? 0 : 1).replace(/\.?0+$/, '')}K`;
  return n.toLocaleString('en-US');
}

/** small diamond picture (inline SVG) for reward lines */
export const DIA_ICON = '<svg class="diaico gi" viewBox="0 0 32 32" aria-hidden="true"><path d="M9 4h14l6 8-13 16L3 12z" fill="#a45cff" stroke="#2f0d73" stroke-width="1.6" stroke-linejoin="round"/><path d="M3 12h26M12 4l-3 8 7 16 7-16-3-8M9 12l7 16" fill="none" stroke="#f3e2ff" stroke-width="1" stroke-opacity=".7"/></svg>';
