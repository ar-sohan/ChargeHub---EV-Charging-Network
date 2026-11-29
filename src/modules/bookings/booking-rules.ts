import { BadRequestException } from '@nestjs/common';

import { hhmmToMinutes, localParts } from '../../common/time/local-time';
import type { OpeningHours } from '../garages/garage.enums';

export const SLOT_MINUTES = 15;
export const MIN_DURATION_MINUTES = 30;
export const MAX_DURATION_MINUTES = 12 * 60;
export const MAX_DAYS_AHEAD = 30;
/** Drivers may check in this early, and are marked no-show this late. */
export const CHECK_IN_EARLY_MINUTES = 15;
export const NO_SHOW_AFTER_MINUTES = 30;
/** Full refund when cancelling at least this long before the start, 50% after. */
export const FREE_CANCELLATION_HOURS = 2;

const round2 = (n: number) => Math.round(n * 100) / 100;

export interface Price {
  hourlyRate: number;
  durationMinutes: number;
  amount: number;
  platformFee: number;
  ownerEarning: number;
}

/** Pure pricing: driver pays rate x time; the platform keeps a percentage. */
export function priceBooking(
  hourlyRate: number,
  startsAt: Date,
  endsAt: Date,
  feePercent: number,
): Price {
  const durationMinutes = Math.round(
    (endsAt.getTime() - startsAt.getTime()) / 60_000,
  );
  const amount = round2((hourlyRate * durationMinutes) / 60);
  const platformFee = round2((amount * feePercent) / 100);
  return {
    hourlyRate,
    durationMinutes,
    amount,
    platformFee,
    ownerEarning: round2(amount - platformFee),
  };
}

/** Validates the window shape: alignment, length, not in the past, not too far ahead. */
export function assertValidWindow(
  startsAt: Date,
  endsAt: Date,
  now = new Date(),
) {
  if (Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime())) {
    throw new BadRequestException('Invalid start or end time');
  }
  const aligned = (d: Date) =>
    d.getUTCSeconds() === 0 &&
    d.getUTCMilliseconds() === 0 &&
    d.getUTCMinutes() % SLOT_MINUTES === 0;
  if (!aligned(startsAt) || !aligned(endsAt)) {
    throw new BadRequestException(
      `Times must be on ${SLOT_MINUTES}-minute boundaries`,
    );
  }
  const minutes = (endsAt.getTime() - startsAt.getTime()) / 60_000;
  if (minutes < MIN_DURATION_MINUTES) {
    throw new BadRequestException(
      `Book at least ${MIN_DURATION_MINUTES} minutes`,
    );
  }
  if (minutes > MAX_DURATION_MINUTES) {
    throw new BadRequestException(
      `Bookings can be at most ${MAX_DURATION_MINUTES / 60} hours`,
    );
  }
  // The current slot is still bookable ("park now").
  if (startsAt.getTime() < now.getTime() - SLOT_MINUTES * 60_000) {
    throw new BadRequestException('That time has already passed');
  }
  if (startsAt.getTime() > now.getTime() + MAX_DAYS_AHEAD * 86_400_000) {
    throw new BadRequestException(
      `You can book up to ${MAX_DAYS_AHEAD} days ahead`,
    );
  }
}

/** True when every slot of the window falls inside the garage's opening hours. */
export function isWithinOpeningHours(
  hours: OpeningHours,
  timeZone: string,
  startsAt: Date,
  endsAt: Date,
) {
  for (
    let t = startsAt.getTime();
    t < endsAt.getTime();
    t += SLOT_MINUTES * 60_000
  ) {
    const local = localParts(new Date(t), timeZone);
    const day = hours[local.weekday];
    if (!day) return false;
    if (
      local.minutes < hhmmToMinutes(day.open) ||
      local.minutes >= hhmmToMinutes(day.close)
    ) {
      return false;
    }
  }
  return true;
}

/** Share of the payment refunded when the driver cancels. */
export function driverRefundPercent(startsAt: Date, now = new Date()) {
  const hoursBefore = (startsAt.getTime() - now.getTime()) / 3_600_000;
  return hoursBefore >= FREE_CANCELLATION_HOURS ? 100 : 50;
}

const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'; // no 0/O/1/I confusion
export function bookingReference(random: Uint8Array) {
  let out = 'CH-';
  for (let i = 0; i < 6; i++) out += ALPHABET[random[i] % ALPHABET.length];
  return out;
}
