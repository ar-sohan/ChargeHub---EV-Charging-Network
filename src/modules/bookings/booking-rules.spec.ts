import { BadRequestException } from '@nestjs/common';

import { ALWAYS_OPEN, OpeningHours } from '../garages/garage.enums';
import { BookingStatus, canTransition } from './booking.enums';
import {
  assertValidWindow,
  bookingReference,
  driverRefundPercent,
  isWithinOpeningHours,
  priceBooking,
} from './booking-rules';

const at = (iso: string) => new Date(iso);
const NOW = at('2026-12-01T04:07:00Z'); // 10:07 in Dhaka, a Tuesday

describe('priceBooking', () => {
  it('charges rate x time and splits the platform fee', () => {
    const p = priceBooking(
      250,
      at('2026-12-01T04:00:00Z'),
      at('2026-12-01T06:30:00Z'),
      10,
    );
    expect(p).toEqual({
      hourlyRate: 250,
      durationMinutes: 150,
      amount: 625,
      platformFee: 62.5,
      ownerEarning: 562.5,
    });
  });

  it('rounds to paisa and keeps amount = fee + earning', () => {
    const p = priceBooking(
      133.33,
      at('2026-12-01T04:00:00Z'),
      at('2026-12-01T04:45:00Z'),
      12.5,
    );
    expect(p.amount).toBe(100);
    expect(p.platformFee + p.ownerEarning).toBeCloseTo(p.amount, 2);
  });
});

describe('assertValidWindow', () => {
  const ok = (s: string, e: string) => () =>
    assertValidWindow(at(s), at(e), NOW);

  it('accepts the current 15-minute slot ("park now")', () => {
    expect(ok('2026-12-01T04:00:00Z', '2026-12-01T05:00:00Z')).not.toThrow();
  });

  it.each([
    [
      'off the 15-minute grid',
      '2026-12-01T05:07:00Z',
      '2026-12-01T06:00:00Z',
      /15-minute/,
    ],
    [
      'shorter than 30 minutes',
      '2026-12-01T05:00:00Z',
      '2026-12-01T05:15:00Z',
      /at least 30/,
    ],
    [
      'longer than 12 hours',
      '2026-12-01T05:00:00Z',
      '2026-12-01T17:15:00Z',
      /at most 12/,
    ],
    [
      'in the past',
      '2026-12-01T03:00:00Z',
      '2026-12-01T04:00:00Z',
      /already passed/,
    ],
    [
      'more than 30 days ahead',
      '2027-01-15T05:00:00Z',
      '2027-01-15T06:00:00Z',
      /30 days/,
    ],
  ])('rejects windows %s', (_name, s, e, msg) => {
    expect(ok(s, e)).toThrow(BadRequestException);
    expect(ok(s, e)).toThrow(msg);
  });
});

describe('isWithinOpeningHours (garage time zone)', () => {
  const hours: OpeningHours = {
    ...ALWAYS_OPEN,
    tue: { open: '08:00', close: '22:00' },
    fri: null,
  };
  const tz = 'Asia/Dhaka';

  it('accepts a window inside local opening hours', () => {
    // 08:00-10:00 Dhaka = 02:00-04:00 UTC
    expect(
      isWithinOpeningHours(
        hours,
        tz,
        at('2026-12-01T02:00:00Z'),
        at('2026-12-01T04:00:00Z'),
      ),
    ).toBe(true);
  });

  it('rejects a window that starts before opening in local time', () => {
    // 07:30 Dhaka, although 01:30 UTC looks like "night" either way
    expect(
      isWithinOpeningHours(
        hours,
        tz,
        at('2026-12-01T01:30:00Z'),
        at('2026-12-01T03:00:00Z'),
      ),
    ).toBe(false);
  });

  it('rejects a window running past closing', () => {
    // 21:30-22:30 Dhaka
    expect(
      isWithinOpeningHours(
        hours,
        tz,
        at('2026-12-01T15:30:00Z'),
        at('2026-12-01T16:30:00Z'),
      ),
    ).toBe(false);
  });

  it('rejects days the garage is closed', () => {
    expect(
      isWithinOpeningHours(
        hours,
        tz,
        at('2026-12-04T04:00:00Z'),
        at('2026-12-04T05:00:00Z'),
      ),
    ).toBe(false);
  });

  it('allows overnight windows for 24-hour garages', () => {
    expect(
      isWithinOpeningHours(
        ALWAYS_OPEN,
        tz,
        at('2026-12-02T17:00:00Z'),
        at('2026-12-02T20:00:00Z'),
      ),
    ).toBe(true);
  });
});

describe('cancellation refunds', () => {
  it('refunds in full two hours or more before the start', () => {
    expect(driverRefundPercent(at('2026-12-01T06:07:00Z'), NOW)).toBe(100);
  });

  it('refunds half inside the two-hour window', () => {
    expect(driverRefundPercent(at('2026-12-01T05:00:00Z'), NOW)).toBe(50);
  });
});

describe('booking lifecycle', () => {
  it.each([
    [BookingStatus.PENDING_PAYMENT, BookingStatus.CONFIRMED, true],
    [BookingStatus.PENDING_PAYMENT, BookingStatus.PAYMENT_REVIEW, true],
    [BookingStatus.PAYMENT_REVIEW, BookingStatus.PENDING_PAYMENT, true],
    [BookingStatus.CONFIRMED, BookingStatus.CHECKED_IN, true],
    [BookingStatus.CHECKED_IN, BookingStatus.COMPLETED, true],
    [BookingStatus.CHECKED_IN, BookingStatus.CANCELLED, false],
    [BookingStatus.COMPLETED, BookingStatus.CANCELLED, false],
    [BookingStatus.EXPIRED, BookingStatus.CONFIRMED, false],
    [BookingStatus.PENDING_PAYMENT, BookingStatus.CHECKED_IN, false],
  ])('%s -> %s allowed: %s', (from, to, allowed) => {
    expect(canTransition(from, to)).toBe(allowed);
  });
});

describe('bookingReference', () => {
  it('uses an unambiguous alphabet', () => {
    const ref = bookingReference(new Uint8Array([0, 1, 2, 3, 4, 255]));
    expect(ref).toMatch(/^CH-[2-9A-HJ-NP-Z]{6}$/);
  });
});
