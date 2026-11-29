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
import { UserRole } from '../users/user.enums';
import {
  AssignTicketDto,
  BoardQuery,
  CreateTicketDto,
  ListTicketsQuery,
  NoteDto,
  OptionalNoteDto,
  ResolveTicketDto,
} from './dto/maintenance.dto';
import { MaintenanceService } from './maintenance.service';

const ALL = [
  UserRole.DRIVER,
  UserRole.GARAGE_OWNER,
  UserRole.TECHNICIAN,
  UserRole.ADMIN,
];
type IdParam = string;

@ApiTags('maintenance')
@Controller('maintenance')
export class MaintenanceController {
  constructor(private readonly maintenance: MaintenanceService) {}

  @Post('tickets')
  @Roles(...ALL)
  @ApiOperation({
    summary:
      'Report a fault or request an upgrade/inspection. Severe faults take the bay offline',
  })
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateTicketDto) {
    return this.maintenance.create(user, dto);
  }

  @Get('tickets')
  @Roles(...ALL)
  @ApiOperation({
    summary:
      'Drivers: reported by me. Owners: my garages. Technicians: my jobs',
  })
  list(@CurrentUser() user: AuthUser, @Query() query: ListTicketsQuery) {
    return this.maintenance.list(user, query);
  }

  @Get('board')
  @Roles(UserRole.TECHNICIAN)
  @ApiOperation({
    summary: 'Unassigned jobs, nearest first when lat/lng are given',
  })
  board(@Query() query: BoardQuery) {
    return this.maintenance.board(query);
  }

  @Get('stats/me')
  @Roles(UserRole.TECHNICIAN)
  stats(@CurrentUser() user: AuthUser) {
    return this.maintenance.technicianStats(user.id);
  }

  @Get('tickets/:id')
  @Roles(...ALL)
  get(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: IdParam) {
    return this.maintenance.get(user, id);
  }

  @Post('tickets/:id/assign')
  @HttpCode(200)
  @Roles(UserRole.ADMIN)
  @Audit('ticket.assign', 'ticket')
  assign(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: IdParam,
    @Body() dto: AssignTicketDto,
  ) {
    return this.maintenance.assign(user, id, dto);
  }

  @Post('tickets/:id/claim')
  @HttpCode(200)
  @Roles(UserRole.TECHNICIAN)
  claim(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: IdParam,
  ) {
    return this.maintenance.claim(user, id);
  }

  @Post('tickets/:id/release')
  @HttpCode(200)
  @Roles(UserRole.TECHNICIAN)
  release(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: IdParam,
    @Body() dto: OptionalNoteDto,
  ) {
    return this.maintenance.release(user, id, dto.note);
  }

  @Post('tickets/:id/start')
  @HttpCode(200)
  @Roles(UserRole.TECHNICIAN)
  start(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: IdParam,
  ) {
    return this.maintenance.start(user, id);
  }

  @Post('tickets/:id/hold')
  @HttpCode(200)
  @Roles(UserRole.TECHNICIAN)
  hold(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: IdParam,
    @Body() dto: NoteDto,
  ) {
    return this.maintenance.hold(user, id, dto.note);
  }

  @Post('tickets/:id/resolve')
  @HttpCode(200)
  @Roles(UserRole.TECHNICIAN)
  resolve(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: IdParam,
    @Body() dto: ResolveTicketDto,
  ) {
    return this.maintenance.resolve(user, id, dto);
  }

  @Post('tickets/:id/notes')
  @HttpCode(200)
  @Roles(...ALL)
  note(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: IdParam,
    @Body() dto: NoteDto,
  ) {
    return this.maintenance.note(user, id, dto.note);
  }

  @Post('tickets/:id/close')
  @HttpCode(200)
  @Roles(UserRole.GARAGE_OWNER, UserRole.ADMIN)
  close(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: IdParam,
    @Body() dto: OptionalNoteDto,
  ) {
    return this.maintenance.close(user, id, dto.note);
  }

  @Post('tickets/:id/reopen')
  @HttpCode(200)
  @Roles(UserRole.GARAGE_OWNER, UserRole.ADMIN)
  reopen(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: IdParam,
    @Body() dto: NoteDto,
  ) {
    return this.maintenance.reopen(user, id, dto.note);
  }

  @Post('tickets/:id/cancel')
  @HttpCode(200)
  @Roles(...ALL)
  cancel(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: IdParam,
    @Body() dto: OptionalNoteDto,
  ) {
    return this.maintenance.cancel(user, id, dto.note);
  }
}
