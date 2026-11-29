import { BullModule, Processor, WorkerHost } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { BookingsModule } from '../bookings/bookings.module';
import { Booking } from '../bookings/entities/booking.entity';
import { GaragesModule } from '../garages/garages.module';
import { UsersModule } from '../users/users.module';
import { MaintenanceTicket, TicketEvent } from './entities/ticket.entity';
import { MaintenanceController } from './maintenance.controller';
import { MAINTENANCE_QUEUE, MaintenanceService } from './maintenance.service';

@Processor(MAINTENANCE_QUEUE)
export class MaintenanceProcessor extends WorkerHost {
  constructor(private readonly maintenance: MaintenanceService) {
    super();
  }

  async process() {
    await this.maintenance.autoClose();
  }
}

@Module({
  imports: [
    GaragesModule,
    BookingsModule,
    UsersModule,
    TypeOrmModule.forFeature([MaintenanceTicket, TicketEvent, Booking]),
    BullModule.registerQueue({ name: MAINTENANCE_QUEUE }),
  ],
  controllers: [MaintenanceController],
  providers: [MaintenanceService, MaintenanceProcessor],
  exports: [MaintenanceService],
})
export class MaintenanceModule {}
