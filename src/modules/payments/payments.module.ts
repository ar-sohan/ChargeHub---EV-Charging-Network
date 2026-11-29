import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { BookingsModule } from '../bookings/bookings.module';
import { Booking } from '../bookings/entities/booking.entity';
import { UsersModule } from '../users/users.module';
import { BookingPaymentsListener } from './booking-payments.listener';
import { EarningsService } from './earnings.service';
import { LedgerEntry } from './entities/ledger-entry.entity';
import { Payment } from './entities/payment.entity';
import { Payout } from './entities/payout.entity';
import { PAYMENT_GATEWAY } from './gateway/payment-gateway';
import {
  SANDBOX_QUEUE,
  SandboxGateway,
  SandboxWebhookDeliverer,
} from './gateway/sandbox.gateway';
import {
  AdminPaymentsController,
  OwnerEarningsController,
  PaymentsController,
  SandboxGatewayController,
} from './payments.controller';
import { PaymentsService } from './payments.service';

@Module({
  imports: [
    BookingsModule,
    UsersModule,
    TypeOrmModule.forFeature([Payment, LedgerEntry, Payout, Booking]),
    BullModule.registerQueue({ name: SANDBOX_QUEUE }),
  ],
  controllers: [
    PaymentsController,
    SandboxGatewayController,
    AdminPaymentsController,
    OwnerEarningsController,
  ],
  providers: [
    PaymentsService,
    EarningsService,
    SandboxGateway,
    SandboxWebhookDeliverer,
    // Swap for a real provider here; nothing else changes.
    { provide: PAYMENT_GATEWAY, useExisting: SandboxGateway },
    BookingPaymentsListener,
  ],
  exports: [PaymentsService, EarningsService],
})
export class PaymentsModule {}
