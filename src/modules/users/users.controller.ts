import { Body, Controller, Get, HttpCode, Patch } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';

import {
  AllowPending,
  AuthUser,
  CurrentUser,
  Roles,
} from '../auth/decorators/auth.decorators';
import {
  ChangePasswordDto,
  UpdateMeDto,
  UpdateOwnerProfileDto,
  UpdateTechnicianProfileDto,
} from './dto/users.dto';
import { UserRole } from './user.enums';
import { UsersService } from './users.service';

@ApiTags('users')
@Controller('users/me')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get()
  @AllowPending()
  @ApiOperation({ summary: 'Current user with role profile' })
  me(@CurrentUser() user: AuthUser) {
    return this.users.getById(user.id);
  }

  @Patch()
  @AllowPending()
  update(@CurrentUser() user: AuthUser, @Body() dto: UpdateMeDto) {
    return this.users.updateMe(user.id, dto);
  }

  @Patch('password')
  @AllowPending()
  @HttpCode(204)
  async changePassword(
    @CurrentUser() user: AuthUser,
    @Body() dto: ChangePasswordDto,
  ) {
    await this.users.changePassword(user.id, dto);
  }

  @Patch('owner-profile')
  @Roles(UserRole.GARAGE_OWNER)
  ownerProfile(
    @CurrentUser() user: AuthUser,
    @Body() dto: UpdateOwnerProfileDto,
  ) {
    return this.users.updateOwnerProfile(user.id, dto);
  }

  @Patch('technician-profile')
  @AllowPending()
  @Roles(UserRole.TECHNICIAN)
  technicianProfile(
    @CurrentUser() user: AuthUser,
    @Body() dto: UpdateTechnicianProfileDto,
  ) {
    return this.users.updateTechnicianProfile(user.id, dto);
  }
}
