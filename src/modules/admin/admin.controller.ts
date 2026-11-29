import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';

import { Audit } from '../../common/audit/audit';
import {
  AuthUser,
  CurrentUser,
  Roles,
} from '../auth/decorators/auth.decorators';
import { ListUsersQueryDto } from '../users/dto/users.dto';
import { UserRole, UserStatus } from '../users/user.enums';
import { UsersService } from '../users/users.service';
import { AdminService } from './admin.service';
import {
  AuditQuery,
  CreateUserByAdminDto,
  StatusReasonDto,
  SuspendDto,
} from './dto/admin.dto';

@ApiTags('admin')
@Roles(UserRole.ADMIN)
@Controller('admin')
export class AdminController {
  constructor(
    private readonly admin: AdminService,
    private readonly users: UsersService,
  ) {}

  @Get('overview')
  @ApiOperation({
    summary:
      'Work queues, user/garage counts, 30-day money and a 14-day series',
  })
  overview() {
    return this.admin.overview();
  }

  @Get('users')
  listUsers(@Query() query: ListUsersQueryDto) {
    return this.users.list(query);
  }

  @Get('users/:id')
  getUser(@Param('id', ParseUUIDPipe) id: string) {
    return this.users.getById(id);
  }

  @Post('users')
  @Audit('user.create', 'user')
  @ApiOperation({ summary: 'Create an account of any role, including admins' })
  createUser(@Body() dto: CreateUserByAdminDto) {
    return this.admin.createUser(dto);
  }

  @Post('users/:id/approve')
  @HttpCode(200)
  @Audit('user.approve', 'user')
  @ApiOperation({ summary: 'Approve a pending technician' })
  approve(
    @CurrentUser() me: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: StatusReasonDto,
  ) {
    return this.admin.setStatus(
      me.id,
      id,
      UserStatus.ACTIVE,
      dto.reason ?? null,
    );
  }

  @Post('users/:id/suspend')
  @HttpCode(200)
  @Audit('user.suspend', 'user')
  @ApiOperation({ summary: 'Suspend and sign out everywhere' })
  suspend(
    @CurrentUser() me: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SuspendDto,
  ) {
    return this.admin.setStatus(me.id, id, UserStatus.SUSPENDED, dto.reason);
  }

  @Post('users/:id/reactivate')
  @HttpCode(200)
  @Audit('user.reactivate', 'user')
  reactivate(
    @CurrentUser() me: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: StatusReasonDto,
  ) {
    return this.admin.setStatus(
      me.id,
      id,
      UserStatus.ACTIVE,
      dto.reason ?? null,
    );
  }

  @Get('audit-logs')
  auditLogs(@Query() query: AuditQuery) {
    return this.admin.auditLogs(query);
  }
}
