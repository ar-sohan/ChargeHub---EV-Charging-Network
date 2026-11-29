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

import {
  AuthUser,
  CurrentUser,
  Public,
  Roles,
} from '../auth/decorators/auth.decorators';
import { UserRole } from '../users/user.enums';
import { BookingsService } from './bookings.service';
import {
  AvailabilityQuery,
  CancelBookingDto,
  CheckOutDto,
  CreateBookingDto,
  ListBookingsQuery,
  QuoteQuery,
} from './dto/bookings.dto';

@ApiTags('bookings')
@Controller()
export class BookingsController {
  constructor(private readonly bookings: BookingsService) {}

  @Get('garages/:id/availability')
  @Public()
  @ApiOperation({ summary: 'Busy intervals per bay for one local day' })
  availability(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: AvailabilityQuery,
  ) {
    return this.bookings.availability(id, query.date);
  }

  @Get('bookings/quote')
  @Public()
  @ApiOperation({
    summary: 'Price and availability for a bay and window, without booking',
  })
  quote(@Query() query: QuoteQuery) {
    return this.bookings.quote(query);
  }

  @Post('bookings')
  @Roles(UserRole.DRIVER)
  @ApiOperation({
    summary: 'Hold a bay; it is released if not paid within the hold window',
  })
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateBookingDto) {
    return this.bookings.create(user.id, dto);
  }

  @Get('bookings')
  @Roles(UserRole.DRIVER, UserRole.GARAGE_OWNER, UserRole.ADMIN)
  @ApiOperation({
    summary: "Drivers see their own, owners their garages', admins all",
  })
  list(@CurrentUser() user: AuthUser, @Query() query: ListBookingsQuery) {
    return this.bookings.list(user, query);
  }

  @Get('bookings/:id')
  @Roles(UserRole.DRIVER, UserRole.GARAGE_OWNER, UserRole.ADMIN)
  get(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.bookings.getForActor(user, id);
  }

  @Post('bookings/:id/cancel')
  @HttpCode(200)
  @Roles(UserRole.DRIVER, UserRole.GARAGE_OWNER, UserRole.ADMIN)
  @ApiOperation({
    summary:
      'Cancel. Drivers: full refund 2h+ before start, 50% after. Owners/admins: full refund',
  })
  cancel(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CancelBookingDto,
  ) {
    return this.bookings.cancel(user, id, dto.reason);
  }

  @Post('bookings/:id/check-in')
  @HttpCode(200)
  @Roles(UserRole.DRIVER, UserRole.GARAGE_OWNER)
  checkIn(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.bookings.checkIn(user, id);
  }

  @Post('bookings/:id/check-out')
  @HttpCode(200)
  @Roles(UserRole.DRIVER, UserRole.GARAGE_OWNER)
  checkOut(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CheckOutDto,
  ) {
    return this.bookings.checkOut(user, id, dto.energyKwh);
  }
}
