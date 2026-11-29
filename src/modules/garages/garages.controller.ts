import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';

import { Audit } from '../../common/audit/audit';
import {
  AuthUser,
  CurrentUser,
  Public,
  Roles,
} from '../auth/decorators/auth.decorators';
import { UserRole } from '../users/user.enums';
import {
  AdminGaragesQuery,
  CreateBayDto,
  CreateGarageDto,
  ReviewGarageDto,
  SearchGaragesQuery,
  UpdateBayDto,
  UpdateGarageDto,
} from './dto/garages.dto';
import { GaragesService } from './garages.service';

@ApiTags('garages')
@Controller('garages')
export class GaragesController {
  constructor(private readonly garages: GaragesService) {}

  @Get()
  @Public()
  @ApiOperation({
    summary:
      'Find garages near a point, optionally only those with a free bay in a time window',
  })
  search(@Query() query: SearchGaragesQuery) {
    return this.garages.search(query);
  }

  @Get(':id')
  @Public()
  detail(@Param('id', ParseUUIDPipe) id: string) {
    return this.garages.getPublic(id);
  }
}

@ApiTags('owner · garages')
@Roles(UserRole.GARAGE_OWNER)
@Controller('owner')
export class OwnerGaragesController {
  constructor(private readonly garages: GaragesService) {}

  @Get('garages')
  list(@CurrentUser() user: AuthUser) {
    return this.garages.listMine(user.id);
  }

  @Post('garages')
  @ApiOperation({ summary: 'Create a draft listing' })
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateGarageDto) {
    return this.garages.create(user.id, dto);
  }

  @Get('garages/:id')
  get(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.garages.getOwned(user.id, id);
  }

  @Patch('garages/:id')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateGarageDto,
  ) {
    return this.garages.update(user.id, id, dto);
  }

  @Post('garages/:id/submit')
  @HttpCode(200)
  @ApiOperation({ summary: 'Send the listing to admins for approval' })
  submit(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.garages.submitForReview(user.id, id);
  }

  @Delete('garages/:id')
  @HttpCode(204)
  async remove(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    await this.garages.remove(user.id, id);
  }

  @Post('garages/:id/bays')
  addBay(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateBayDto,
  ) {
    return this.garages.addBay(user.id, id, dto);
  }

  @Patch('bays/:bayId')
  updateBay(
    @CurrentUser() user: AuthUser,
    @Param('bayId', ParseUUIDPipe) bayId: string,
    @Body() dto: UpdateBayDto,
  ) {
    return this.garages.updateBay(user.id, bayId, dto);
  }

  @Delete('bays/:bayId')
  @HttpCode(204)
  async removeBay(
    @CurrentUser() user: AuthUser,
    @Param('bayId', ParseUUIDPipe) bayId: string,
  ) {
    await this.garages.removeBay(user.id, bayId);
  }
}

@ApiTags('admin · garages')
@Roles(UserRole.ADMIN)
@Controller('admin/garages')
export class AdminGaragesController {
  constructor(private readonly garages: GaragesService) {}

  @Get()
  list(@Query() query: AdminGaragesQuery) {
    return this.garages.adminList(query);
  }

  @Get(':id')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.garages.adminGet(id);
  }

  @Post(':id/approve')
  @HttpCode(200)
  @Audit('garage.approve', 'garage')
  approve(
    @CurrentUser() admin: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReviewGarageDto,
  ) {
    return this.garages.review(id, admin.id, 'approve', dto.note);
  }

  @Post(':id/reject')
  @HttpCode(200)
  @Audit('garage.reject', 'garage')
  reject(
    @CurrentUser() admin: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReviewGarageDto,
  ) {
    return this.garages.review(id, admin.id, 'reject', dto.note);
  }

  @Post(':id/suspend')
  @HttpCode(200)
  @Audit('garage.suspend', 'garage')
  suspend(
    @CurrentUser() admin: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReviewGarageDto,
  ) {
    return this.garages.review(id, admin.id, 'suspend', dto.note);
  }
}
