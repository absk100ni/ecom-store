// Centralized store-wide constants — single source of truth.

const env = import.meta.env;

/** Store name used in titles, toasts, Razorpay modal, and legal references. */
export const STORE_NAME = env.VITE_STORE_NAME || 'LucubraElec';

/** Maximum saved addresses per authenticated customer. */
export const MAX_SAVED_ADDRESSES = 3;

/** Shipping rules (in paise). Must match backend internal/order/handler.go. */
export const FLAT_SHIPPING_THRESHOLD = 99900; // ₹999
export const FLAT_SHIPPING_CHARGE = 8900; // ₹89
export const SHIPPING_RATE_PERCENT = 10;

/** Compute shipping from merchandise value after discounts. */
export const getShippingCost = (merchandiseValuePaise: number): number => {
  const value = Math.max(0, Math.round(merchandiseValuePaise));
  return value <= FLAT_SHIPPING_THRESHOLD
    ? FLAT_SHIPPING_CHARGE
    : Math.round((value * SHIPPING_RATE_PERCENT) / 100);
};

/** Partial payment collects at least shipping, while preserving product advance rules. */
export const getAdvanceAmount = (totalPaise: number, shippingPaise: number, advancePercent: number): number => {
  const percentageAdvance = Math.ceil((totalPaise * advancePercent) / 100 / 100) * 100;
  return Math.min(Math.max(percentageAdvance, shippingPaise), totalPaise);
};
