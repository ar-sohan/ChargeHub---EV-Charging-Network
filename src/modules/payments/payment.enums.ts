export enum PaymentMethod {
  /** Card through the (sandbox) hosted checkout. Captured instantly. */
  CARD = 'CARD',
  /** bKash "Send Money" to the merchant number; an admin validates the TrxID. */
  BKASH = 'BKASH',
  /** Nagad "Send Money"; validated the same way. */
  NAGAD = 'NAGAD',
}

export const MANUAL_METHODS = [
  PaymentMethod.BKASH,
  PaymentMethod.NAGAD,
] as const;

export enum PaymentStatus {
  /** Checkout session open at the gateway. */
  INITIATED = 'INITIATED',
  /** Manual payment submitted, waiting for an admin to check the TrxID. */
  AWAITING_VERIFICATION = 'AWAITING_VERIFICATION',
  /** Gateway took the money; booking is confirmed; admin reconciliation pending. */
  CAPTURED = 'CAPTURED',
  /** Admin validated the payment. Only verified money is paid out to owners. */
  VERIFIED = 'VERIFIED',
  FAILED = 'FAILED',
  REJECTED = 'REJECTED',
  /** Session abandoned or booking ended before the driver paid. */
  CANCELLED = 'CANCELLED',
  /** Money must go back to the driver by hand (manual wallets). */
  REFUND_PENDING = 'REFUND_PENDING',
  PARTIALLY_REFUNDED = 'PARTIALLY_REFUNDED',
  REFUNDED = 'REFUNDED',
}

/** A booking can have at most one payment in these states at a time. */
export const LIVE_PAYMENT_SQL = `('INITIATED','AWAITING_VERIFICATION','CAPTURED','VERIFIED','REFUND_PENDING','PARTIALLY_REFUNDED')`;

export enum LedgerEntryType {
  /** Owner's share of a settled booking. */
  EARNING = 'EARNING',
  /** Funds reserved when the owner requests a payout (negative). */
  PAYOUT = 'PAYOUT',
  /** Payout rejected: reserved funds returned (positive). */
  PAYOUT_REVERSAL = 'PAYOUT_REVERSAL',
}

export enum PayoutStatus {
  REQUESTED = 'REQUESTED',
  PAID = 'PAID',
  REJECTED = 'REJECTED',
}

export const PaymentEvents = {
  Captured: 'payment.captured',
  Verified: 'payment.verified',
} as const;
