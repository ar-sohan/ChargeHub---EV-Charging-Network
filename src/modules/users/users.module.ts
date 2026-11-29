import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { AuthStateService } from '../auth/auth-state.service';
import { OwnerProfile } from './entities/owner-profile.entity';
import { TechnicianProfile } from './entities/technician-profile.entity';
import { User } from './entities/user.entity';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';

@Module({
  imports: [TypeOrmModule.forFeature([User, OwnerProfile, TechnicianProfile])],
  controllers: [UsersController],
  providers: [UsersService, AuthStateService],
  exports: [UsersService, AuthStateService, TypeOrmModule],
})
export class UsersModule {}
