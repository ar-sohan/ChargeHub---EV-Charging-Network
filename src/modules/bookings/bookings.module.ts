import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { GaragesModule } from '../garages/garages.module';
import { BookingsController } from './bookings.controller';
import { BookingsProcessor } from './bookings.processor';
import { BOOKINGS_QUEUE, BookingsService } from './bookings.service';
import { Booking } from './entities/booking.entity';

@Module({
  imports: [
    GaragesModule,
    TypeOrmModule.forFeature([Booking]),
    BullModule.registerQueue({ name: BOOKINGS_QUEUE }),
  ],
  controllers: [BookingsController],
  providers: [BookingsService, BookingsProcessor],
  exports: [BookingsService],
})
export class BookingsModule {}
