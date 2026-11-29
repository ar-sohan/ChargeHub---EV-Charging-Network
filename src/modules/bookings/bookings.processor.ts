import { Processor, WorkerHost } from '@nestjs/bullmq';
import type { Job } from 'bullmq';

import { BOOKINGS_QUEUE, BookingsService } from './bookings.service';

/** Time-based booking work: hold expiry, reminders and the minute sweep. */
@Processor(BOOKINGS_QUEUE)
export class BookingsProcessor extends WorkerHost {
  constructor(private readonly bookings: BookingsService) {
    super();
  }

  async process(job: Job<{ bookingId?: string }>) {
    switch (job.name) {
      case 'expire':
        return this.bookings.expireHold(job.data.bookingId!);
      case 'remind':
        return this.bookings.remind(job.data.bookingId!);
      case 'sweep':
        return this.bookings.sweep();
    }
  }
}
