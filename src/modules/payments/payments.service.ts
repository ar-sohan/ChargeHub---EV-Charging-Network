import { randomBytes } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  forwardRef,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';
import { Brackets, In, Repository } from 'typeorm';

import { paginate } from '../../common/dto/pagination.dto';
import { formatBdt } from '../../common/time/format';
import { PG, pgCode } from '../../database/database-errors';
import { CacheService } from '../../redis/cache.service';
import { AuthUser } from '../auth/decorators/auth.decorators';
import {
  BookingCancelledEvent,
  BookingStatus,
} from '../bookings/booking.enums';
import { BookingsService } from '../bookings/bookings.service';
import { Booking } from '../bookings/entities/booking.entity';
import { NotificationsService } from '../notifications/notifications.service';
import { User } from '../users/entities/user.entity';
import { UserRole } from '../users/user.enums';
import { normalisePhone } from '../users/users.service';
import {
  CheckoutDto,
  ListPaymentsQuery,
  ManualPaymentDto,
  RefundPaymentDto,
} from './dto/payments.dto';
import { EarningsService } from './earnings.service';
import { Payment } from './entities/payment.entity';
import { PAYMENT_GATEWAY } from './gateway/payment-gateway';
import type { PaymentGateway } from './gateway/payment-gateway';
import {
  MANUAL_METHODS,
  PaymentEvents,
  PaymentMethod,
  PaymentStatus,
} from './payment.enums';

const round2 = (n: number) => Math.round(n * 100) / 100;
const reference = () => `PAY-${randomBytes(5).toString('hex').toUpperCase()}`;
const isManual = (m: PaymentMethod) =>
  (MANUAL_METHODS as readonly PaymentMethod[]).includes(m);

@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);

  constructor(
    @InjectRepository(Payment) private readonly payments: Repository<Payment>,
    @InjectRepository(Booking)
    private readonly bookingsRepo: Repository<Booking>,
    @InjectRepository(User) private readonly users: Repository<User>,
    @Inject(PAYMENT_GATEWAY) private readonly gateway: PaymentGateway,
    @Inject(forwardRef(() => BookingsService))
    private readonly bookings: BookingsService,
    private readonly earnings: EarningsService,
    private readonly notifications: NotificationsService,
    private readonly cache: CacheService,
    private readonly events: EventEmitter2,
    private readonly config: ConfigService,
  ) {}

  methods() {
    const wallets = [
      {
        method: PaymentMethod.BKASH,
        number: this.config.get<string>('MERCHANT_BKASH_NUMBER'),
      },
      {
        method: PaymentMethod.NAGAD,
        number: this.config.get<string>('MERCHANT_NAGAD_NUMBER'),
      },
    ].filter((w) => w.number);
    return {
      gateway: this.gateway.name,
      sandbox: this.gateway.name === 'sandbox',
      methods: [
        {
          method: PaymentMethod.CARD,
          kind: 'instant',
          label: 'Card',
          instructions:
            'Pay on the secure checkout page. Your booking is confirmed immediately.',
        },
        ...wallets.map((w) => ({
          method: w.method,
          kind: 'manual',
          label: w.method === PaymentMethod.BKASH ? 'bKash' : 'Nagad',
          merchantNumber: w.number,
          instructions: `Use "Send Money" to ${w.number}, then enter the TrxID from the SMS. An admin confirms it, usually within minutes.`,
        })),
      ],
    };
  }

  // ------------------------------------------------------------ driver

  private async payableBooking(driverId: string, bookingId: string) {
    const booking = await this.bookingsRepo.findOne({
      where: { id: bookingId, driverId },
      relations: { garage: true, bay: true },
    });
    if (!booking) throw new NotFoundException('Booking not found');
    if (booking.status !== BookingStatus.PENDING_PAYMENT) {
      throw new ConflictException('This booking is not waiting for payment');
    }
    if (booking.holdExpiresAt && booking.holdExpiresAt < new Date()) {
      throw new ConflictException(
        'The hold on this bay has expired. Please book again.',
      );
    }
    return booking;
  }

  /** Close any abandoned checkout so the booking can be paid another way. */
  private async cancelOpenAttempts(bookingId: string) {
    await this.payments.update(
      { bookingId, status: PaymentStatus.INITIATED },
      {
        status: PaymentStatus.CANCELLED,
        failureReason: 'Superseded by a new payment attempt',
      },
    );
  }

  async checkout(driverId: string, dto: CheckoutDto) {
    if (dto.idempotencyKey) {
      const existing = await this.payments.findOne({
        where: { driverId, idempotencyKey: dto.idempotencyKey },
      });
      if (
        existing?.status === PaymentStatus.INITIATED &&
        existing.gatewaySessionId
      ) {
        const base = this.config.getOrThrow<string>('FRONTEND_URL');
        return {
          payment: existing,
          checkoutUrl: `${base}/pay/sandbox/${existing.gatewaySessionId}`,
        };
      }
    }
    const booking = await this.payableBooking(driverId, dto.bookingId);
    const driver = await this.users.findOneByOrFail({ id: driverId });
    await this.cancelOpenAttempts(booking.id);

    const payment = await this.payments.save(
      this.payments.create({
        reference: reference(),
        bookingId: booking.id,
        driverId,
        amount: booking.amount,
        currency: booking.currency,
        method: PaymentMethod.CARD,
        status: PaymentStatus.INITIATED,
        idempotencyKey: dto.idempotencyKey ?? null,
      }),
    );
    const base = this.config.getOrThrow<string>('FRONTEND_URL');
    const session = await this.gateway.createCheckout({
      paymentId: payment.id,
      reference: booking.reference,
      amount: booking.amount,
      currency: booking.currency,
      description: `Bay ${booking.bay.label} · ${booking.garage.name}`,
      customerEmail: driver.email,
      returnUrl: `${base}/app/bookings/${booking.id}?payment=${payment.id}`,
    });
    await this.payments.update(payment.id, {
      gatewaySessionId: session.sessionId,
    });
    return {
      payment: { ...payment, gatewaySessionId: session.sessionId },
      checkoutUrl: session.checkoutUrl,
      expiresAt: session.expiresAt,
    };
  }

  async submitManual(driverId: string, dto: ManualPaymentDto) {
    const booking = await this.payableBooking(driverId, dto.bookingId);
    await this.cancelOpenAttempts(booking.id);
    let payment: Payment;
    try {
      payment = await this.payments.save(
        this.payments.create({
          reference: reference(),
          bookingId: booking.id,
          driverId,
          amount: booking.amount,
          currency: booking.currency,
          method: dto.method,
          status: PaymentStatus.AWAITING_VERIFICATION,
          walletTxnId: dto.walletTxnId,
          payerAccount: normalisePhone(dto.payerAccount),
        }),
      );
    } catch (err) {
      if (pgCode(err) === PG.UNIQUE_VIOLATION) {
        throw new ConflictException(
          'This transaction ID has already been submitted',
        );
      }
      throw err;
    }
    await this.bookings.markPaymentReview(booking.id);
    await this.notifications.notifyRole(UserRole.ADMIN, {
      type: 'payment.awaiting_verification',
      title: `Verify ${dto.method === PaymentMethod.BKASH ? 'bKash' : 'Nagad'} payment ${formatBdt(payment.amount)}`,
      body: `TrxID ${dto.walletTxnId} from ${payment.payerAccount} for booking ${booking.reference}.`,
      data: { paymentId: payment.id, bookingId: booking.id },
    });
    return payment;
  }

  // ------------------------------------------------------------ gateway webhook

  async handleGatewayWebhook(rawBody: Buffer, signature: string | undefined) {
    const event = this.gateway.parseWebhook(rawBody, signature);
    // Gateways deliver at-least-once; process each event id exactly once.
    const fresh = await this.cache.setIfAbsent(
      `webhook:${event.id}`,
      7 * 86_400,
    );
    if (!fresh) return { received: true, duplicate: true };

    const payment = await this.payments.findOne({
      where: { gatewaySessionId: event.data.sessionId },
    });
    if (!payment) {
      this.logger.warn(`webhook for unknown session ${event.data.sessionId}`);
      return { received: true };
    }

    if (event.type === 'payment.failed') {
      if (payment.status === PaymentStatus.INITIATED) {
        await this.payments.update(payment.id, {
          status: PaymentStatus.FAILED,
          failureReason: event.data.reason,
        });
        await this.notifications.notify(payment.driverId, {
          type: 'payment.failed',
          title: 'Payment failed',
          body: `${event.data.reason}. Your bay is still held, so you can try another card or method.`,
          data: { paymentId: payment.id, bookingId: payment.bookingId },
        });
      }
      return { received: true };
    }

    if (payment.status !== PaymentStatus.INITIATED) return { received: true };
    await this.payments.update(payment.id, {
      status: PaymentStatus.CAPTURED,
      gatewayTxnId: event.data.txnId,
      instrument: event.data.instrument,
    });
    try {
      await this.bookings.confirm(payment.bookingId);
      this.events.emit(PaymentEvents.Captured, { paymentId: payment.id });
    } catch (err) {
      if (!(err instanceof ConflictException)) throw err;
      // Money arrived after the hold expired or the booking was cancelled: give it back.
      await this.refundThroughGateway(
        { ...payment, gatewayTxnId: event.data.txnId },
        payment.amount,
        'Payment arrived after the booking was released',
      );
      await this.notifications.notify(payment.driverId, {
        type: 'payment.refunded',
        title: 'Payment refunded',
        body: `Your payment of ${formatBdt(payment.amount)} came in after the bay was released, so we refunded it in full.`,
        data: { paymentId: payment.id, bookingId: payment.bookingId },
      });
    }
    return { received: true };
  }

  // ------------------------------------------------------------ reads

  async list(actor: AuthUser, query: ListPaymentsQuery) {
    const qb = this.payments
      .createQueryBuilder('p')
      .innerJoin('p.booking', 'b')
      .addSelect(['b.id', 'b.reference', 'b.startsAt', 'b.endsAt', 'b.status'])
      .innerJoin('b.garage', 'g')
      .addSelect(['g.id', 'g.name', 'g.area'])
      .innerJoin('p.driver', 'd')
      .addSelect(['d.id', 'd.fullName', 'd.email', 'd.phone'])
      .orderBy(
        'p.createdAt',
        query.status === PaymentStatus.AWAITING_VERIFICATION ? 'ASC' : 'DESC',
      )
      .skip(query.skip)
      .take(query.pageSize);
    if (actor.role !== UserRole.ADMIN)
      qb.andWhere('p.driverId = :me', { me: actor.id });
    if (query.status)
      qb.andWhere('p.status = :status', { status: query.status });
    if (query.method)
      qb.andWhere('p.method = :method', { method: query.method });
    if (query.q) {
      const q = `%${query.q.toUpperCase()}%`;
      qb.andWhere(
        new Brackets((w) =>
          w
            .where('p.reference LIKE :q', { q })
            .orWhere('b.reference LIKE :q', { q })
            .orWhere('p.walletTxnId LIKE :q', { q })
            .orWhere('p.payerAccount LIKE :q', { q }),
        ),
      );
    }
    const [items, total] = await qb.getManyAndCount();
    return paginate(items, total, query);
  }

  async get(actor: AuthUser, id: string) {
    const payment = await this.payments.findOne({
      where: {
        id,
        ...(actor.role === UserRole.ADMIN ? {} : { driverId: actor.id }),
      },
      relations: { booking: { garage: true, bay: true }, driver: true },
    });
    if (!payment) throw new NotFoundException('Payment not found');
    return payment;
  }

  async summary() {
    const rows = await this.payments
      .createQueryBuilder('p')
      .select('p.status', 'status')
      .addSelect('count(*)::int', 'count')
      .addSelect('coalesce(sum(p.amount), 0)::float', 'amount')
      .groupBy('p.status')
      .getRawMany<{ status: PaymentStatus; count: number; amount: number }>();
    return Object.fromEntries(
      rows.map((r) => [r.status, { count: r.count, amount: r.amount }]),
    );
  }

  // ------------------------------------------------------------ admin validation

  async verify(adminId: string, id: string) {
    const payment = await this.payments.findOneByOrFail({ id });
    if (
      ![PaymentStatus.AWAITING_VERIFICATION, PaymentStatus.CAPTURED].includes(
        payment.status,
      )
    ) {
      throw new ConflictException(
        `A ${payment.status.toLowerCase()} payment cannot be verified`,
      );
    }
    const res = await this.payments.update(
      { id, status: payment.status },
      {
        status: PaymentStatus.VERIFIED,
        verifiedAt: new Date(),
        verifiedById: adminId,
      },
    );
    if (!res.affected)
      throw new ConflictException(
        'Payment changed while you were reviewing it',
      );

    if (payment.status === PaymentStatus.AWAITING_VERIFICATION) {
      await this.bookings.confirm(payment.bookingId);
    }
    this.events.emit(PaymentEvents.Verified, { paymentId: id });
    await this.earnings.settle(payment.bookingId);
    return this.payments.findOneByOrFail({ id });
  }

  async reject(adminId: string, id: string, reason: string) {
    const payment = await this.payments.findOneByOrFail({ id });
    const res = await this.payments.update(
      { id, status: PaymentStatus.AWAITING_VERIFICATION },
      {
        status: PaymentStatus.REJECTED,
        rejectionReason: reason,
        verifiedById: adminId,
        verifiedAt: null,
      },
    );
    if (!res.affected) {
      throw new ConflictException(
        'Only payments awaiting verification can be rejected',
      );
    }
    const booking = await this.bookingsRepo.findOneByOrFail({
      id: payment.bookingId,
    });
    const canRetry = booking.startsAt.getTime() > Date.now();
    if (canRetry) await this.bookings.reopenForPayment(booking.id);
    else
      await this.bookings.cancelBySystem(
        booking.id,
        'Payment could not be verified',
      );
    await this.notifications.notify(payment.driverId, {
      type: 'payment.rejected',
      title: 'We could not verify your payment',
      body: `${reason}.${canRetry ? ' Your bay is held again for a few minutes so you can pay another way.' : ''}`,
      data: { paymentId: id, bookingId: booking.id },
      email: true,
    });
    return this.payments.findOneByOrFail({ id });
  }

  /**
   * Admin refund. Manual wallets need the transfer reference the admin used to
   * send the money back; card refunds go through the gateway.
   */
  async refund(adminId: string, id: string, dto: RefundPaymentDto) {
    const payment = await this.payments.findOneByOrFail({ id });
    const refundable = [
      PaymentStatus.REFUND_PENDING,
      PaymentStatus.CAPTURED,
      PaymentStatus.VERIFIED,
      PaymentStatus.PARTIALLY_REFUNDED,
    ];
    if (!refundable.includes(payment.status)) {
      throw new ConflictException(
        `A ${payment.status.toLowerCase()} payment cannot be refunded`,
      );
    }
    const remaining = round2(payment.amount - payment.refundedAmount);
    const amount = round2(dto.amount ?? (payment.refundDueAmount || remaining));
    if (amount > remaining)
      throw new BadRequestException(
        `At most ${formatBdt(remaining)} can be refunded`,
      );

    if (isManual(payment.method)) {
      if (!dto.reference) {
        throw new BadRequestException(
          'Enter the transfer ID you used to send the money back',
        );
      }
      await this.recordRefund(payment, amount, dto.reference);
    } else {
      await this.refundThroughGateway(payment, amount, dto.reason);
    }
    this.logger.log({ adminId, paymentId: id, amount }, 'refund recorded');
    await this.notifications.notify(payment.driverId, {
      type: 'payment.refunded',
      title: `${formatBdt(amount)} refunded`,
      body: `Refund for payment ${payment.reference}: ${dto.reason}.`,
      data: { paymentId: id, bookingId: payment.bookingId },
      email: true,
    });
    await this.earnings.settle(payment.bookingId);
    return this.payments.findOneByOrFail({ id });
  }

  private async refundThroughGateway(
    payment: Payment,
    amount: number,
    reason: string,
  ) {
    if (!payment.gatewayTxnId)
      throw new ConflictException('No gateway transaction to refund');
    const { refundId } = await this.gateway.refund({
      gatewayTxnId: payment.gatewayTxnId,
      amount,
      reason,
    });
    await this.recordRefund(payment, amount, refundId);
  }

  private async recordRefund(payment: Payment, amount: number, ref: string) {
    const refunded = round2(payment.refundedAmount + amount);
    await this.payments.update(payment.id, {
      refundedAmount: refunded,
      refundDueAmount: 0,
      refundedAt: new Date(),
      refundReference: ref,
      status:
        refunded >= payment.amount
          ? PaymentStatus.REFUNDED
          : PaymentStatus.PARTIALLY_REFUNDED,
    });
  }

  // ------------------------------------------------------------ booking cancelled

  async onBookingCancelled(e: BookingCancelledEvent) {
    const payment = await this.payments.findOne({
      where: {
        bookingId: e.bookingId,
        status: In([
          PaymentStatus.INITIATED,
          PaymentStatus.AWAITING_VERIFICATION,
          PaymentStatus.CAPTURED,
          PaymentStatus.VERIFIED,
        ]),
      },
    });
    if (!payment) return;

    if (payment.status === PaymentStatus.INITIATED) {
      await this.payments.update(payment.id, {
        status: PaymentStatus.CANCELLED,
        failureReason: 'Booking cancelled before payment',
      });
      return;
    }

    // Unverified manual money: refund it all once an admin confirms it really arrived.
    const percent =
      payment.status === PaymentStatus.AWAITING_VERIFICATION
        ? 100
        : e.refundPercent;
    const due = round2((payment.amount * percent) / 100);
    if (due <= 0) {
      await this.earnings.settle(payment.bookingId);
      return;
    }

    if (isManual(payment.method)) {
      await this.payments.update(payment.id, {
        status: PaymentStatus.REFUND_PENDING,
        refundDueAmount: due,
      });
      await this.notifications.notifyRole(UserRole.ADMIN, {
        type: 'payment.refund_due',
        title: `Refund ${formatBdt(due)} by ${payment.method === PaymentMethod.BKASH ? 'bKash' : 'Nagad'}`,
        body: `Send ${formatBdt(due)} to ${payment.payerAccount} for payment ${payment.reference} and record the transfer ID.`,
        data: { paymentId: payment.id, bookingId: payment.bookingId },
      });
    } else {
      await this.refundThroughGateway(
        payment,
        due,
        `Booking cancelled (${percent}% refund)`,
      );
    }
    await this.notifications.notify(payment.driverId, {
      type: 'payment.refund_started',
      title: `Refund of ${formatBdt(due)} on its way`,
      body: isManual(payment.method)
        ? `We will send it to ${payment.payerAccount} shortly.`
        : 'It will appear on your card statement in a few days.',
      data: { paymentId: payment.id, bookingId: payment.bookingId },
    });
    await this.earnings.settle(payment.bookingId);
  }
}
