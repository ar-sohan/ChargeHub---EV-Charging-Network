import { Injectable } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';

import { BookingEvents } from '../bookings/booking.enums';
import type { BookingCancelledEvent } from '../bookings/booking.enums';
import { EarningsService } from './earnings.service';
import { PaymentsService } from './payments.service';

/** Money side effects of booking lifecycle events. */
@Injectable()
export class BookingPaymentsListener {
  constructor(
    private readonly payments: PaymentsService,
    private readonly earnings: EarningsService,
  ) {}

  @OnEvent(BookingEvents.Cancelled, { async: true, promisify: true })
  onCancelled(e: BookingCancelledEvent) {
    return this.payments.onBookingCancelled(e);
  }

  @OnEvent([BookingEvents.Completed, BookingEvents.NoShow], {
    async: true,
    promisify: true,
  })
  onSessionOver(e: { bookingId: string }) {
    return this.earnings.settle(e.bookingId);
  }
}
