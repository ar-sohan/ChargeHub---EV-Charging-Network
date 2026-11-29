import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { Bay } from './entities/bay.entity';
import { Garage } from './entities/garage.entity';
import {
  AdminGaragesController,
  GaragesController,
  OwnerGaragesController,
} from './garages.controller';
import { GaragesService } from './garages.service';

@Module({
  imports: [TypeOrmModule.forFeature([Garage, Bay])],
  controllers: [
    GaragesController,
    OwnerGaragesController,
    AdminGaragesController,
  ],
  providers: [GaragesService],
  exports: [GaragesService, TypeOrmModule],
})
export class GaragesModule {}
