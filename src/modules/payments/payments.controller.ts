import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { ApiExcludeEndpoint, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { RawBodyRequest } from '@nestjs/common';
import type { Request } from 'express';

import { Audit } from '../../common/audit/audit';
import { PaginationQueryDto } from '../../common/dto/pagination.dto';
import {
  AuthUser,
  CurrentUser,
  Public,
  Roles,
} from '../auth/decorators/auth.decorators';
import { UserRole } from '../users/user.enums';
import {
  CheckoutDto,
  ListPaymentsQuery,
  ListPayoutsQuery,
  ManualPaymentDto,
  ProcessPayoutDto,
  RefundPaymentDto,
  RejectPaymentDto,
  RequestPayoutDto,
  SandboxPayDto,
} from './dto/payments.dto';
import { EarningsService } from './earnings.service';
import { SandboxGateway } from './gateway/sandbox.gateway';
import { PaymentsService } from './payments.service';

@ApiTags('payments')
@Controller('payments')
export class PaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  @Get('methods')
  @Public()
  methods() {
    return this.payments.methods();
  }

  @Post('checkout')
  @Roles(UserRole.DRIVER)
  @ApiOperation({
    summary: 'Start a card checkout; returns the hosted payment page URL',
  })
  checkout(@CurrentUser() user: AuthUser, @Body() dto: CheckoutDto) {
    return this.payments.checkout(user.id, dto);
  }

  @Post('manual')
  @Roles(UserRole.DRIVER)
  @ApiOperation({
    summary: 'Submit a bKash/Nagad TrxID for admin verification',
  })
  manual(@CurrentUser() user: AuthUser, @Body() dto: ManualPaymentDto) {
    return this.payments.submitManual(user.id, dto);
  }

  @Get()
  @Roles(UserRole.DRIVER)
  list(@CurrentUser() user: AuthUser, @Query() query: ListPaymentsQuery) {
    return this.payments.list(user, query);
  }

  @Get(':id')
  @Roles(UserRole.DRIVER, UserRole.ADMIN)
  get(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.payments.get(user, id);
  }
}

/** The sandbox gateway's own endpoints: hosted page data, card submit, webhook. */
@ApiTags('payments · sandbox gateway')
@Public()
@Controller('payments')
export class SandboxGatewayController {
  constructor(
    private readonly gateway: SandboxGateway,
    private readonly payments: PaymentsService,
  ) {}

  @Get('sandbox/sessions/:sessionId')
  session(@Param('sessionId') sessionId: string) {
    return this.gateway.getSession(sessionId);
  }

  @Post('sandbox/sessions/:sessionId/pay')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  pay(@Param('sessionId') sessionId: string, @Body() dto: SandboxPayDto) {
    return this.gateway.pay(sessionId, dto);
  }

  @Post('webhooks/sandbox')
  @HttpCode(200)
  @ApiExcludeEndpoint()
  webhook(
    @Req() req: RawBodyRequest<Request>,
    @Headers('x-sandbox-signature') signature?: string,
  ) {
    return this.payments.handleGatewayWebhook(
      req.rawBody ?? Buffer.from(''),
      signature,
    );
  }
}

@ApiTags('admin · payments')
@Roles(UserRole.ADMIN)
@Controller('admin')
export class AdminPaymentsController {
  constructor(
    private readonly payments: PaymentsService,
    private readonly earnings: EarningsService,
  ) {}

  @Get('payments')
  @ApiOperation({
    summary: 'Payments, oldest first when filtering the verification queue',
  })
  list(@CurrentUser() user: AuthUser, @Query() query: ListPaymentsQuery) {
    return this.payments.list(user, query);
  }

  @Get('payments/summary')
  summary() {
    return this.payments.summary();
  }

  @Post('payments/:id/verify')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Validate a payment (confirms manual-payment bookings)',
  })
  @Audit('payment.verify', 'payment')
  verify(
    @CurrentUser() admin: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.payments.verify(admin.id, id);
  }

  @Post('payments/:id/reject')
  @HttpCode(200)
  @Audit('payment.reject', 'payment')
  reject(
    @CurrentUser() admin: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RejectPaymentDto,
  ) {
    return this.payments.reject(admin.id, id, dto.reason);
  }

  @Post('payments/:id/refund')
  @HttpCode(200)
  @Audit('payment.refund', 'payment')
  refund(
    @CurrentUser() admin: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RefundPaymentDto,
  ) {
    return this.payments.refund(admin.id, id, dto);
  }

  @Get('payouts')
  payouts(@Query() query: ListPayoutsQuery) {
    return this.earnings.listPayouts(query);
  }

  @Post('payouts/:id/mark-paid')
  @HttpCode(200)
  @Audit('payout.mark_paid', 'payout')
  markPaid(
    @CurrentUser() admin: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ProcessPayoutDto,
  ) {
    return this.earnings.processPayout(
      admin.id,
      id,
      'paid',
      dto.reference,
      dto.note,
    );
  }

  @Post('payouts/:id/reject')
  @HttpCode(200)
  @Audit('payout.reject', 'payout')
  rejectPayout(
    @CurrentUser() admin: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ProcessPayoutDto,
  ) {
    return this.earnings.processPayout(
      admin.id,
      id,
      'rejected',
      undefined,
      dto.note,
    );
  }
}

@ApiTags('owner · earnings')
@Roles(UserRole.GARAGE_OWNER)
@Controller('owner')
export class OwnerEarningsController {
  constructor(private readonly earnings: EarningsService) {}

  @Get('earnings')
  overview(@CurrentUser() user: AuthUser) {
    return this.earnings.overview(user.id);
  }

  @Get('earnings/ledger')
  ledger(@CurrentUser() user: AuthUser, @Query() query: PaginationQueryDto) {
    return this.earnings.entries(user.id, query);
  }

  @Get('payouts')
  payouts(@CurrentUser() user: AuthUser, @Query() query: ListPayoutsQuery) {
    return this.earnings.listPayouts(query, user.id);
  }

  @Post('payouts')
  @ApiOperation({ summary: 'Withdraw available balance to the payout account' })
  request(@CurrentUser() user: AuthUser, @Body() dto: RequestPayoutDto) {
    return this.earnings.requestPayout(user.id, dto.amount);
  }
}
