export enum BookingStatus {
  /** Bay held for the driver while they pay. Expires after the hold window. */
  PENDING_PAYMENT = 'PENDING_PAYMENT',
  /** Manual bKash/Nagad payment submitted; an admin is checking it. Bay stays held. */
  PAYMENT_REVIEW = 'PAYMENT_REVIEW',
  CONFIRMED = 'CONFIRMED',
  CHECKED_IN = 'CHECKED_IN',
  COMPLETED = 'COMPLETED',
  CANCELLED = 'CANCELLED',
  EXPIRED = 'EXPIRED',
  NO_SHOW = 'NO_SHOW',
}

/** Statuses that occupy the bay; the exclusion constraint only applies to these. */
export const HOLDING_STATUSES = [
  BookingStatus.PENDING_PAYMENT,
  BookingStatus.PAYMENT_REVIEW,
  BookingStatus.CONFIRMED,
  BookingStatus.CHECKED_IN,
] as const;

export const HOLDING_SQL = `('PENDING_PAYMENT','PAYMENT_REVIEW','CONFIRMED','CHECKED_IN')`;

const T = BookingStatus;
/** Allowed lifecycle moves. Anything else is a bug or a race and is rejected. */
export const TRANSITIONS: Record<BookingStatus, BookingStatus[]> = {
  [T.PENDING_PAYMENT]: [T.PAYMENT_REVIEW, T.CONFIRMED, T.CANCELLED, T.EXPIRED],
  [T.PAYMENT_REVIEW]: [T.CONFIRMED, T.PENDING_PAYMENT, T.CANCELLED, T.EXPIRED],
  [T.CONFIRMED]: [T.CHECKED_IN, T.CANCELLED, T.NO_SHOW],
  [T.CHECKED_IN]: [T.COMPLETED],
  [T.COMPLETED]: [],
  [T.CANCELLED]: [],
  [T.EXPIRED]: [],
  [T.NO_SHOW]: [],
};

export const canTransition = (from: BookingStatus, to: BookingStatus) =>
  TRANSITIONS[from].includes(to);

export enum CancelledBy {
  DRIVER = 'DRIVER',
  OWNER = 'OWNER',
  ADMIN = 'ADMIN',
  SYSTEM = 'SYSTEM',
}

export const BookingEvents = {
  Created: 'booking.created',
  Confirmed: 'booking.confirmed',
  Cancelled: 'booking.cancelled',
  Expired: 'booking.expired',
  CheckedIn: 'booking.checked_in',
  Completed: 'booking.completed',
  NoShow: 'booking.no_show',
} as const;

export interface BookingCancelledEvent {
  bookingId: string;
  /** 0..100: how much of what the driver paid goes back to them. */
  refundPercent: number;
  by: CancelledBy;
  reason: string | null;
}
