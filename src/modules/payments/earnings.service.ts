import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, IsNull, Not, Repository } from 'typeorm';

import { paginate, PaginationQueryDto } from '../../common/dto/pagination.dto';
import { formatBdt } from '../../common/time/format';
import { PG, pgCode } from '../../database/database-errors';
import { rawQuery } from '../../database/raw-query';
import { BookingStatus } from '../bookings/booking.enums';
import { Booking } from '../bookings/entities/booking.entity';
import { NotificationsService } from '../notifications/notifications.service';
import { OwnerProfile } from '../users/entities/owner-profile.entity';
import { UserRole } from '../users/user.enums';
import { ListPayoutsQuery } from './dto/payments.dto';
import { LedgerEntry } from './entities/ledger-entry.entity';
import { Payment } from './entities/payment.entity';
import { Payout } from './entities/payout.entity';
import { LedgerEntryType, PaymentStatus, PayoutStatus } from './payment.enums';

export const MIN_PAYOUT = 500;
const round2 = (n: number) => Math.round(n * 100) / 100;
const SETTLED_BOOKING = [
  BookingStatus.COMPLETED,
  BookingStatus.NO_SHOW,
  BookingStatus.CANCELLED,
];

/**
 * Owner money. A booking settles into the ledger once (a) an admin has
 * verified its payment and (b) the booking is over, with any refund already
 * returned. The owner earns their share of whatever the driver kept paid.
 */
@Injectable()
export class EarningsService {
  private readonly logger = new Logger(EarningsService.name);

  constructor(
    @InjectRepository(LedgerEntry)
    private readonly ledger: Repository<LedgerEntry>,
    @InjectRepository(Payout) private readonly payouts: Repository<Payout>,
    @InjectRepository(Payment) private readonly payments: Repository<Payment>,
    @InjectRepository(Booking) private readonly bookings: Repository<Booking>,
    @InjectRepository(OwnerProfile)
    private readonly owners: Repository<OwnerProfile>,
    @InjectDataSource() private readonly db: DataSource,
    private readonly notifications: NotificationsService,
  ) {}

  async settle(bookingId: string) {
    const booking = await this.bookings.findOne({
      where: { id: bookingId },
      relations: { garage: true },
    });
    if (!booking || !SETTLED_BOOKING.includes(booking.status)) return;
    const payment = await this.payments.findOne({
      where: { bookingId, verifiedAt: Not(IsNull()) },
      order: { createdAt: 'DESC' },
    });
    if (!payment || payment.status === PaymentStatus.REFUND_PENDING) return;

    const retained = round2(payment.amount - payment.refundedAmount);
    if (retained <= 0) return;
    // Owner keeps the same share of what was retained as of the original price.
    const amount = round2((retained * booking.ownerEarning) / booking.amount);
    try {
      await this.ledger.insert({
        ownerId: booking.garage.ownerId,
        type: LedgerEntryType.EARNING,
        amount,
        bookingId,
        description: `Booking ${booking.reference}`,
      });
    } catch (err) {
      if (pgCode(err) === PG.UNIQUE_VIOLATION) return; // already settled
      throw err;
    }
    await this.notifications.notify(booking.garage.ownerId, {
      type: 'earning.settled',
      title: `${formatBdt(amount)} added to your balance`,
      body: `From booking ${booking.reference} at ${booking.garage.name}.`,
      data: { bookingId },
    });
  }

  async balance(ownerId: string) {
    const row = await this.ledger
      .createQueryBuilder('l')
      .select('coalesce(sum(l.amount), 0)::float', 'balance')
      .where('l.ownerId = :ownerId', { ownerId })
      .getRawOne<{ balance: number }>();
    return round2(row?.balance ?? 0);
  }

  async overview(ownerId: string) {
    const [available, totals, pending, monthly] = await Promise.all([
      this.balance(ownerId),
      this.ledger
        .createQueryBuilder('l')
        .select(
          `coalesce(sum(l.amount) FILTER (WHERE l.type = 'EARNING'), 0)::float`,
          'earned',
        )
        .where('l.ownerId = :ownerId', { ownerId })
        .getRawOne<{ earned: number }>(),
      // Booked and paid but not yet settled (session not over or payment not verified).
      rawQuery<{ pending: number }>(
        this.db,
        `SELECT coalesce(sum(b.owner_earning), 0)::float AS pending
           FROM bookings b JOIN garages g ON g.id = b.garage_id
          WHERE g.owner_id = $1
            AND b.status IN ('CONFIRMED','CHECKED_IN','COMPLETED','NO_SHOW')
            AND NOT EXISTS (SELECT 1 FROM ledger_entries l WHERE l.booking_id = b.id AND l.type = 'EARNING')`,
        [ownerId],
      ),
      rawQuery<{ month: string; amount: number }>(
        this.db,
        `SELECT to_char(date_trunc('month', l.created_at AT TIME ZONE 'Asia/Dhaka'), 'YYYY-MM') AS month,
                sum(l.amount)::float AS amount
           FROM ledger_entries l
          WHERE l.owner_id = $1 AND l.type = 'EARNING'
            AND l.created_at > now() - interval '6 months'
          GROUP BY 1 ORDER BY 1`,
        [ownerId],
      ),
    ]);
    const profile = await this.owners.findOne({ where: { userId: ownerId } });
    return {
      currency: 'BDT',
      available,
      lifetimeEarned: round2(totals?.earned ?? 0),
      pendingSettlement: round2(pending[0]?.pending ?? 0),
      minimumPayout: MIN_PAYOUT,
      payoutAccount: profile?.payoutMethod
        ? { method: profile.payoutMethod, account: profile.payoutAccount }
        : null,
      monthly,
    };
  }

  async entries(ownerId: string, query: PaginationQueryDto) {
    const [items, total] = await this.ledger.findAndCount({
      where: { ownerId },
      order: { createdAt: 'DESC' },
      skip: query.skip,
      take: query.pageSize,
    });
    return paginate(items, total, query);
  }

  async requestPayout(ownerId: string, requested?: number) {
    const profile = await this.owners.findOne({ where: { userId: ownerId } });
    if (!profile?.payoutMethod || !profile.payoutAccount) {
      throw new BadRequestException(
        'Add a payout account (bKash, Nagad or bank) in your profile first',
      );
    }
    const payout = await this.db.transaction(async (m) => {
      // Serialise payout requests per owner so the balance can't be spent twice.
      await m.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
        `payout:${ownerId}`,
      ]);
      const row = await m
        .getRepository(LedgerEntry)
        .createQueryBuilder('l')
        .select('coalesce(sum(l.amount), 0)::float', 'balance')
        .where('l.ownerId = :ownerId', { ownerId })
        .getRawOne<{ balance: number }>();
      const balance = row?.balance ?? 0;
      const amount = round2(requested ?? balance);
      if (amount < MIN_PAYOUT)
        throw new BadRequestException(
          `Minimum payout is ${formatBdt(MIN_PAYOUT)}`,
        );
      if (amount > round2(balance)) {
        throw new BadRequestException(
          `You can withdraw up to ${formatBdt(round2(balance))}`,
        );
      }
      const p = await m.save(
        m.create(Payout, {
          ownerId,
          amount,
          method: profile.payoutMethod!,
          account: profile.payoutAccount!,
          status: PayoutStatus.REQUESTED,
        }),
      );
      await m.insert(LedgerEntry, {
        ownerId,
        type: LedgerEntryType.PAYOUT,
        amount: -amount,
        payoutId: p.id,
        description: `Payout to ${profile.payoutMethod} ${profile.payoutAccount}`,
      });
      return p;
    });
    await this.notifications.notifyRole(UserRole.ADMIN, {
      type: 'payout.requested',
      title: `Payout request ${formatBdt(payout.amount)}`,
      body: `Send to ${payout.method} ${payout.account}.`,
      data: { payoutId: payout.id },
    });
    return payout;
  }

  async listPayouts(query: ListPayoutsQuery, ownerId?: string) {
    const [items, total] = await this.payouts.findAndCount({
      where: {
        ...(ownerId ? { ownerId } : {}),
        ...(query.status ? { status: query.status } : {}),
      },
      relations: ownerId ? {} : { owner: true },
      order: {
        createdAt: query.status === PayoutStatus.REQUESTED ? 'ASC' : 'DESC',
      },
      skip: query.skip,
      take: query.pageSize,
    });
    return paginate(items, total, query);
  }

  async processPayout(
    adminId: string,
    id: string,
    decision: 'paid' | 'rejected',
    reference?: string,
    note?: string,
  ) {
    const payout = await this.payouts.findOneBy({ id });
    if (!payout) throw new NotFoundException('Payout not found');
    if (decision === 'paid' && !reference) {
      throw new BadRequestException(
        'Enter the transfer ID of the payment you sent',
      );
    }
    if (decision === 'rejected' && !note)
      throw new BadRequestException('Tell the owner why');

    await this.db.transaction(async (m) => {
      const res = await m.update(
        Payout,
        { id, status: PayoutStatus.REQUESTED },
        {
          status:
            decision === 'paid' ? PayoutStatus.PAID : PayoutStatus.REJECTED,
          reference: reference ?? null,
          note: note ?? null,
          processedAt: new Date(),
          processedById: adminId,
        },
      );
      if (!res.affected)
        throw new ConflictException('This payout was already processed');
      if (decision === 'rejected') {
        await m.insert(LedgerEntry, {
          ownerId: payout.ownerId,
          type: LedgerEntryType.PAYOUT_REVERSAL,
          amount: payout.amount,
          payoutId: id,
          description: 'Payout rejected, funds returned to balance',
        });
      }
    });
    await this.notifications.notify(payout.ownerId, {
      type: `payout.${decision}`,
      title:
        decision === 'paid'
          ? `${formatBdt(payout.amount)} sent`
          : 'Payout request declined',
      body:
        decision === 'paid'
          ? `Sent to ${payout.method} ${payout.account}. Reference ${reference}.`
          : `${note}. The amount is back in your balance.`,
      data: { payoutId: id },
      email: true,
    });
    return this.payouts.findOneByOrFail({ id });
  }

  /** Bookings whose session ended: settle any that were already verified. */
  async settleMany(bookingIds: string[]) {
    for (const id of bookingIds) await this.settle(id);
  }

  pendingPayoutCount() {
    return this.payouts.count({
      where: { status: In([PayoutStatus.REQUESTED]) },
    });
  }
}
