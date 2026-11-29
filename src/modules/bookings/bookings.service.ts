import { randomBytes } from 'node:crypto';
import { InjectQueue } from '@nestjs/bullmq';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import type { Queue } from 'bullmq';
import {
  Brackets,
  DataSource,
  EntityManager,
  In,
  LessThan,
  Repository,
} from 'typeorm';

import { paginate } from '../../common/dto/pagination.dto';
import { formatBdt, formatWindow } from '../../common/time/format';
import { startOfLocalDay } from '../../common/time/local-time';
import { PG, pgCode } from '../../database/database-errors';
import { CacheService } from '../../redis/cache.service';
import { AuthUser } from '../auth/decorators/auth.decorators';
import { Bay } from '../garages/entities/bay.entity';
import { BayKind, BayStatus } from '../garages/garage.enums';
import { CACHE_AVAILABILITY, GaragesService } from '../garages/garages.service';
import { NotificationsService } from '../notifications/notifications.service';
import { RealtimeGateway } from '../notifications/realtime.gateway';
import { UserRole } from '../users/user.enums';
import {
  BookingCancelledEvent,
  BookingEvents,
  BookingStatus,
  CancelledBy,
  canTransition,
  HOLDING_SQL,
  HOLDING_STATUSES,
} from './booking.enums';
import {
  assertValidWindow,
  bookingReference,
  CHECK_IN_EARLY_MINUTES,
  driverRefundPercent,
  isWithinOpeningHours,
  NO_SHOW_AFTER_MINUTES,
  priceBooking,
} from './booking-rules';
import {
  CreateBookingDto,
  ListBookingsQuery,
  QuoteQuery,
} from './dto/bookings.dto';
import { Booking } from './entities/booking.entity';

export const BOOKINGS_QUEUE = 'bookings';
const MAX_OPEN_HOLDS_PER_DRIVER = 3;
/** Checked-in sessions nobody closed are completed automatically after this. */
const AUTO_COMPLETE_AFTER_MINUTES = 120;
const OVERSTAY_GRACE_MINUTES = 10;

@Injectable()
export class BookingsService implements OnModuleInit {
  private readonly logger = new Logger(BookingsService.name);
  private readonly holdMinutes: number;
  private readonly feePercent: number;

  constructor(
    @InjectRepository(Booking) private readonly bookings: Repository<Booking>,
    @InjectDataSource() private readonly db: DataSource,
    @InjectQueue(BOOKINGS_QUEUE) private readonly queue: Queue,
    private readonly garages: GaragesService,
    private readonly cache: CacheService,
    private readonly notifications: NotificationsService,
    private readonly realtime: RealtimeGateway,
    private readonly events: EventEmitter2,
    config: ConfigService,
  ) {
    this.holdMinutes = config.get<number>('BOOKING_HOLD_MINUTES', 15);
    this.feePercent = config.get<number>('PLATFORM_FEE_PERCENT', 10);
  }

  async onModuleInit() {
    // Search only returns garages with a bay that is free for the whole window.
    this.garages.registerAvailabilityFilter({
      sql: (b, from, to) =>
        `NOT EXISTS (SELECT 1 FROM bookings bk WHERE bk.bay_id = ${b}.id AND bk.status IN ${HOLDING_SQL}
          AND tstzrange(bk.starts_at, bk.ends_at, '[)') && tstzrange(${from}::timestamptz, ${to}::timestamptz, '[)'))`,
    });
    // One scheduler across all instances (BullMQ dedupes by id).
    await this.queue.upsertJobScheduler(
      'sweep',
      { every: 60_000 },
      { name: 'sweep' },
    );
  }

  // ------------------------------------------------------------ quote/create

  async quote(dto: QuoteQuery) {
    const startsAt = new Date(dto.startsAt);
    const endsAt = new Date(dto.endsAt);
    assertValidWindow(startsAt, endsAt);
    const bay = await this.garages.getBookableBay(dto.bayId);
    const open = isWithinOpeningHours(
      bay.garage.openingHours,
      bay.garage.timezone,
      startsAt,
      endsAt,
    );
    const clash = await this.findClash(
      this.db.manager,
      bay.id,
      startsAt,
      endsAt,
    );
    return {
      bayId: bay.id,
      startsAt,
      endsAt,
      available: open && !clash,
      reason: !open
        ? 'Garage is closed for part of this window'
        : clash
          ? 'Bay is taken for part of this window'
          : null,
      ...priceBooking(bay.pricePerHour, startsAt, endsAt, this.feePercent),
      currency: 'BDT',
      holdMinutes: this.holdMinutes,
    };
  }

  async create(driverId: string, dto: CreateBookingDto) {
    const startsAt = new Date(dto.startsAt);
    const endsAt = new Date(dto.endsAt);
    assertValidWindow(startsAt, endsAt);
    const bay = await this.garages.getBookableBay(dto.bayId);
    if (bay.garage.ownerId === driverId) {
      throw new BadRequestException('You cannot book a bay in your own garage');
    }
    if (
      !isWithinOpeningHours(
        bay.garage.openingHours,
        bay.garage.timezone,
        startsAt,
        endsAt,
      )
    ) {
      throw new BadRequestException(
        'The garage is closed for part of that window',
      );
    }
    const openHolds = await this.bookings.count({
      where: {
        driverId,
        status: In([
          BookingStatus.PENDING_PAYMENT,
          BookingStatus.PAYMENT_REVIEW,
        ]),
      },
    });
    if (openHolds >= MAX_OPEN_HOLDS_PER_DRIVER) {
      throw new ConflictException(
        'Finish paying for your held bookings before reserving more',
      );
    }

    const price = priceBooking(
      bay.pricePerHour,
      startsAt,
      endsAt,
      this.feePercent,
    );
    const holdExpiresAt = new Date(Date.now() + this.holdMinutes * 60_000);

    // The Redis lock gives a friendly answer under contention; the exclusion
    // constraint is the real guarantee even if Redis is unavailable.
    const booking = await this.cache.withLock(`bay:${bay.id}`, 5_000, () =>
      this.db.transaction(async (m) => {
        if (await this.findClash(m, bay.id, startsAt, endsAt)) {
          throw new ConflictException(
            'That bay is already booked for part of this window',
          );
        }
        for (let attempt = 0; ; attempt++) {
          try {
            return await m.save(
              m.create(Booking, {
                reference: bookingReference(randomBytes(6)),
                driverId,
                bayId: bay.id,
                garageId: bay.garageId,
                startsAt,
                endsAt,
                status: BookingStatus.PENDING_PAYMENT,
                holdExpiresAt,
                vehiclePlate: dto.vehiclePlate ?? null,
                vehicleModel: dto.vehicleModel ?? null,
                ...price,
              }),
            );
          } catch (err) {
            if (pgCode(err) === PG.UNIQUE_VIOLATION && attempt < 3) continue; // reference clash
            throw err;
          }
        }
      }),
    );

    await this.queue.add(
      'expire',
      { bookingId: booking.id },
      {
        jobId: `expire-${booking.id}-${holdExpiresAt.getTime()}`,
        delay: this.holdMinutes * 60_000,
      },
    );
    await this.availabilityChanged(bay.garageId, bay.id);
    this.events.emit(BookingEvents.Created, { bookingId: booking.id });
    await this.notifications.notify(driverId, {
      type: 'booking.held',
      title: `Bay ${bay.label} held for ${this.holdMinutes} minutes`,
      body: `${bay.garage.name}, ${formatWindow(startsAt, endsAt, bay.garage.timezone)}. Pay ${formatBdt(price.amount)} to confirm.`,
      data: { bookingId: booking.id },
    });
    return this.getForActor(
      { id: driverId, role: UserRole.DRIVER } as AuthUser,
      booking.id,
    );
  }

  private findClash(
    m: EntityManager,
    bayId: string,
    startsAt: Date,
    endsAt: Date,
  ) {
    return m
      .createQueryBuilder(Booking, 'b')
      .where('b.bayId = :bayId', { bayId })
      .andWhere(`b.status IN ${HOLDING_SQL}`)
      .andWhere(
        `tstzrange(b.startsAt, b.endsAt, '[)') && tstzrange(:s, :e, '[)')`,
        {
          s: startsAt,
          e: endsAt,
        },
      )
      .getExists();
  }

  // ------------------------------------------------------------ reads

  private baseQuery() {
    return this.bookings
      .createQueryBuilder('b')
      .innerJoin('b.bay', 'bay')
      .addSelect([
        'bay.id',
        'bay.label',
        'bay.kind',
        'bay.connector',
        'bay.powerKw',
      ])
      .innerJoin('b.garage', 'g')
      .addSelect([
        'g.id',
        'g.name',
        'g.area',
        'g.addressLine',
        'g.latitude',
        'g.longitude',
        'g.timezone',
        'g.contactPhone',
        'g.ownerId',
      ])
      .innerJoin('b.driver', 'd')
      .addSelect(['d.id', 'd.fullName', 'd.phone']);
  }

  async getForActor(actor: AuthUser, id: string) {
    const booking = await this.baseQuery().where('b.id = :id', { id }).getOne();
    if (!booking) throw new NotFoundException('Booking not found');
    this.assertCanSee(actor, booking);
    return booking;
  }

  private assertCanSee(actor: AuthUser, b: Booking) {
    const ok =
      actor.role === UserRole.ADMIN ||
      b.driverId === actor.id ||
      (actor.role === UserRole.GARAGE_OWNER && b.garage.ownerId === actor.id);
    if (!ok) throw new NotFoundException('Booking not found');
  }

  async list(actor: AuthUser, query: ListBookingsQuery) {
    const qb = this.baseQuery().skip(query.skip).take(query.pageSize);
    if (actor.role === UserRole.GARAGE_OWNER)
      qb.andWhere('g.ownerId = :me', { me: actor.id });
    else if (actor.role !== UserRole.ADMIN)
      qb.andWhere('b.driverId = :me', { me: actor.id });

    if (query.status)
      qb.andWhere('b.status = :status', { status: query.status });
    if (query.garageId)
      qb.andWhere('b.garageId = :garageId', { garageId: query.garageId });
    if (query.date) {
      const from = startOfLocalDay(query.date, 'Asia/Dhaka');
      qb.andWhere('b.startsAt >= :from AND b.startsAt < :to', {
        from,
        to: new Date(from.getTime() + 86_400_000),
      });
    }
    if (query.q && actor.role !== UserRole.DRIVER) {
      const q = `%${query.q.toLowerCase()}%`;
      qb.andWhere(
        new Brackets((w) =>
          w
            .where('LOWER(b.reference) LIKE :q', { q })
            .orWhere('LOWER(b.vehiclePlate) LIKE :q', { q })
            .orWhere('LOWER(d.fullName) LIKE :q', { q }),
        ),
      );
    }
    const now = new Date();
    if (query.scope === 'upcoming') {
      qb.andWhere('b.endsAt > :now', { now }).andWhere(
        `b.status IN ${HOLDING_SQL}`,
      );
      qb.orderBy('b.startsAt', 'ASC');
    } else if (query.scope === 'active') {
      qb.andWhere(`b.status IN ${HOLDING_SQL}`).orderBy('b.startsAt', 'ASC');
    } else if (query.scope === 'past') {
      qb.andWhere(
        new Brackets((w) =>
          w
            .where('b.endsAt <= :now', { now })
            .orWhere(`b.status NOT IN ${HOLDING_SQL}`),
        ),
      ).orderBy('b.startsAt', 'DESC');
    } else {
      qb.orderBy('b.createdAt', 'DESC');
    }
    const [items, total] = await qb.getManyAndCount();
    return paginate(items, total, query);
  }

  /** Busy intervals per bay for one local day; drives the booking timeline UI. */
  async availability(garageId: string, date: string) {
    const garage = await this.garages.getPublic(garageId);
    return this.cache.getOrSet(
      CACHE_AVAILABILITY,
      `day:${garageId}:${date}`,
      15,
      async () => {
        const from = startOfLocalDay(date, garage.timezone);
        const to = new Date(from.getTime() + 86_400_000);
        const rows = await this.bookings
          .createQueryBuilder('b')
          .select(['b.bayId', 'b.startsAt', 'b.endsAt'])
          .where('b.garageId = :garageId', { garageId })
          .andWhere(`b.status IN ${HOLDING_SQL}`)
          .andWhere('b.startsAt < :to AND b.endsAt > :from', { from, to })
          .orderBy('b.startsAt')
          .getMany();
        const weekday = new Intl.DateTimeFormat('en-US', {
          timeZone: garage.timezone,
          weekday: 'short',
        })
          .format(new Date(from.getTime() + 12 * 3_600_000))
          .toLowerCase() as keyof typeof garage.openingHours;
        return {
          garageId,
          date,
          timezone: garage.timezone,
          dayStart: from,
          openingHours: garage.openingHours[weekday],
          bays: garage.bays.map((bay) => ({
            bayId: bay.id,
            label: bay.label,
            kind: bay.kind,
            status: bay.status,
            busy: rows
              .filter((r) => r.bayId === bay.id)
              .map((r) => ({ start: r.startsAt, end: r.endsAt })),
          })),
        };
      },
    );
  }

  // ------------------------------------------------------------ state changes

  /**
   * Atomic compare-and-set on status, so concurrent actors (driver cancelling
   * while an admin verifies payment) can never both win.
   */
  private async transition(
    id: string,
    to: BookingStatus,
    patch: Partial<Booking> = {},
    from?: BookingStatus[],
  ) {
    const allowed = (
      from ?? (Object.values(BookingStatus) as BookingStatus[])
    ).filter((s) => canTransition(s, to));
    const res = await this.bookings
      .createQueryBuilder()
      .update(Booking)
      .set({ ...patch, status: to })
      .where('id = :id AND status IN (:...allowed)', { id, allowed })
      .execute();
    if (!res.affected) {
      const current = await this.bookings.findOne({
        where: { id },
        select: { id: true, status: true },
      });
      if (!current) throw new NotFoundException('Booking not found');
      throw new ConflictException(
        `This booking is ${current.status.toLowerCase().replace('_', ' ')} and cannot be changed that way`,
      );
    }
    return this.baseQuery().where('b.id = :id', { id }).getOneOrFail();
  }

  /** Payment captured or verified. Called by the payments module. */
  async confirm(id: string) {
    const b = await this.transition(id, BookingStatus.CONFIRMED, {
      holdExpiresAt: null,
    });
    const remindAt = b.startsAt.getTime() - 30 * 60_000;
    if (remindAt > Date.now()) {
      await this.queue.add(
        'remind',
        { bookingId: id },
        { jobId: `remind-${id}`, delay: remindAt - Date.now() },
      );
    }
    const when = formatWindow(b.startsAt, b.endsAt, b.garage.timezone);
    await this.notifications.notify(b.driverId, {
      type: 'booking.confirmed',
      title: `Booking ${b.reference} confirmed`,
      body: `Bay ${b.bay.label} at ${b.garage.name}, ${when}. Show this reference at the gate.`,
      data: { bookingId: id },
      email: true,
    });
    await this.notifications.notify(b.garage.ownerId, {
      type: 'booking.new',
      title: `New booking for bay ${b.bay.label}`,
      body: `${b.driver.fullName}, ${when}${b.vehiclePlate ? ` · ${b.vehiclePlate}` : ''}. You earn ${formatBdt(b.ownerEarning)}.`,
      data: { bookingId: id, garageId: b.garageId },
    });
    this.events.emit(BookingEvents.Confirmed, { bookingId: id });
    return b;
  }

  async markPaymentReview(id: string) {
    return this.transition(
      id,
      BookingStatus.PAYMENT_REVIEW,
      { holdExpiresAt: null },
      [BookingStatus.PENDING_PAYMENT],
    );
  }

  /** Admin rejected a manual payment: give the driver a fresh hold to try again. */
  async reopenForPayment(id: string) {
    const holdExpiresAt = new Date(Date.now() + this.holdMinutes * 60_000);
    const b = await this.transition(
      id,
      BookingStatus.PENDING_PAYMENT,
      { holdExpiresAt },
      [BookingStatus.PAYMENT_REVIEW],
    );
    await this.queue.add(
      'expire',
      { bookingId: id },
      {
        jobId: `expire-${id}-${holdExpiresAt.getTime()}`,
        delay: this.holdMinutes * 60_000,
      },
    );
    return b;
  }

  async cancel(actor: AuthUser, id: string, reason?: string) {
    const booking = await this.getForActor(actor, id);
    const by =
      actor.role === UserRole.ADMIN
        ? CancelledBy.ADMIN
        : booking.driverId === actor.id
          ? CancelledBy.DRIVER
          : CancelledBy.OWNER;
    if (by === CancelledBy.OWNER && !reason) {
      throw new BadRequestException(
        'Tell the driver why the booking is cancelled',
      );
    }
    if (
      booking.status === BookingStatus.CONFIRMED &&
      booking.startsAt <= new Date() &&
      by === CancelledBy.DRIVER
    ) {
      throw new ConflictException(
        'This booking has started; check in or wait for it to end',
      );
    }
    const refundPercent =
      by === CancelledBy.DRIVER && booking.status === BookingStatus.CONFIRMED
        ? driverRefundPercent(booking.startsAt)
        : 100;
    return this.cancelInternal(booking, by, reason ?? null, refundPercent);
  }

  /** System cancellation, e.g. the bay broke down and no other bay was free. */
  async cancelBySystem(id: string, reason: string) {
    const booking = await this.baseQuery()
      .where('b.id = :id', { id })
      .getOneOrFail();
    return this.cancelInternal(booking, CancelledBy.SYSTEM, reason, 100);
  }

  private async cancelInternal(
    booking: Booking,
    by: CancelledBy,
    reason: string | null,
    refundPercent: number,
  ) {
    const b = await this.transition(booking.id, BookingStatus.CANCELLED, {
      cancelledAt: new Date(),
      cancelledBy: by,
      cancellationReason: reason,
      holdExpiresAt: null,
    });
    await this.availabilityChanged(b.garageId, b.bayId);
    this.events.emit(BookingEvents.Cancelled, {
      bookingId: b.id,
      refundPercent,
      by,
      reason,
    } satisfies BookingCancelledEvent);

    const when = formatWindow(b.startsAt, b.endsAt, b.garage.timezone);
    if (by !== CancelledBy.DRIVER) {
      await this.notifications.notify(b.driverId, {
        type: 'booking.cancelled',
        title: `Booking ${b.reference} was cancelled`,
        body: `${b.garage.name}, ${when}.${reason ? ` Reason: ${reason}.` : ''} Any payment will be refunded in full.`,
        data: { bookingId: b.id },
        email: true,
      });
    }
    if (
      by !== CancelledBy.OWNER &&
      booking.status === BookingStatus.CONFIRMED
    ) {
      await this.notifications.notify(b.garage.ownerId, {
        type: 'booking.cancelled',
        title: `Booking ${b.reference} cancelled`,
        body: `Bay ${b.bay.label}, ${when} is free again.`,
        data: { bookingId: b.id, garageId: b.garageId },
      });
    }
    return b;
  }

  async checkIn(actor: AuthUser, id: string) {
    const booking = await this.getForActor(actor, id);
    const now = Date.now();
    if (now < booking.startsAt.getTime() - CHECK_IN_EARLY_MINUTES * 60_000) {
      throw new ConflictException(
        `Check-in opens ${CHECK_IN_EARLY_MINUTES} minutes before your slot`,
      );
    }
    if (now >= booking.endsAt.getTime())
      throw new ConflictException('This booking has already ended');
    const b = await this.transition(
      id,
      BookingStatus.CHECKED_IN,
      { checkedInAt: new Date() },
      [BookingStatus.CONFIRMED],
    );
    this.events.emit(BookingEvents.CheckedIn, { bookingId: id });
    const other = actor.id === b.driverId ? b.garage.ownerId : b.driverId;
    await this.notifications.notify(other, {
      type: 'booking.checked_in',
      title: `${b.reference} checked in`,
      body: `Bay ${b.bay.label} at ${b.garage.name} is now in use.`,
      data: { bookingId: id },
    });
    return b;
  }

  async checkOut(actor: AuthUser | null, id: string, energyKwh?: number) {
    if (actor) await this.getForActor(actor, id);
    const current = await this.bookings.findOneByOrFail({ id });
    const now = new Date();
    const overstay = Math.max(
      0,
      Math.round((now.getTime() - current.endsAt.getTime()) / 60_000) -
        OVERSTAY_GRACE_MINUTES,
    );
    const b = await this.transition(
      id,
      BookingStatus.COMPLETED,
      {
        checkedOutAt: now,
        energyKwh: energyKwh ?? null,
        overstayMinutes: overstay,
      },
      [BookingStatus.CHECKED_IN],
    );
    await this.availabilityChanged(b.garageId, b.bayId);
    this.events.emit(BookingEvents.Completed, { bookingId: id });
    await this.notifications.notify(b.driverId, {
      type: 'booking.completed',
      title: `Thanks for parking at ${b.garage.name}`,
      body: `${b.reference} is complete${energyKwh ? `, ${energyKwh} kWh delivered` : ''}.`,
      data: { bookingId: id },
    });
    return b;
  }

  // ------------------------------------------------------------ jobs

  async expireHold(id: string) {
    const booking = await this.bookings.findOne({ where: { id } });
    if (
      !booking ||
      booking.status !== BookingStatus.PENDING_PAYMENT ||
      !booking.holdExpiresAt ||
      booking.holdExpiresAt > new Date()
    ) {
      return; // paid, cancelled, or hold was extended
    }
    try {
      const b = await this.transition(
        id,
        BookingStatus.EXPIRED,
        { holdExpiresAt: null },
        [BookingStatus.PENDING_PAYMENT],
      );
      await this.availabilityChanged(b.garageId, b.bayId);
      this.events.emit(BookingEvents.Expired, { bookingId: id });
      await this.notifications.notify(b.driverId, {
        type: 'booking.expired',
        title: `Hold on bay ${b.bay.label} expired`,
        body: `We released ${b.garage.name}, ${formatWindow(b.startsAt, b.endsAt, b.garage.timezone)} because payment wasn't completed.`,
        data: { bookingId: id },
      });
    } catch (err) {
      if (!(err instanceof ConflictException)) throw err;
    }
  }

  async remind(id: string) {
    const b = await this.baseQuery().where('b.id = :id', { id }).getOne();
    if (!b || b.status !== BookingStatus.CONFIRMED) return;
    await this.notifications.notify(b.driverId, {
      type: 'booking.reminder',
      title: `Starting soon: bay ${b.bay.label}`,
      body: `${b.garage.name}, ${b.garage.addressLine}. ${formatWindow(b.startsAt, b.endsAt, b.garage.timezone)}.`,
      data: { bookingId: id },
    });
  }

  /** Safety net run every minute: late expiries, no-shows, forgotten check-outs. */
  async sweep() {
    const now = Date.now();
    const stale = await this.bookings.find({
      where: {
        status: BookingStatus.PENDING_PAYMENT,
        holdExpiresAt: LessThan(new Date(now)),
      },
      select: { id: true },
      take: 200,
    });
    for (const s of stale) await this.expireHold(s.id);

    const noShows = await this.bookings.find({
      where: {
        status: BookingStatus.CONFIRMED,
        startsAt: LessThan(new Date(now - NO_SHOW_AFTER_MINUTES * 60_000)),
      },
      relations: { bay: true, garage: true },
      take: 200,
    });
    for (const b of noShows) {
      await this.transition(b.id, BookingStatus.NO_SHOW, {}, [
        BookingStatus.CONFIRMED,
      ]).catch(() => null);
      await this.availabilityChanged(b.garageId, b.bayId);
      await this.notifications.notify(b.driverId, {
        type: 'booking.no_show',
        title: `Marked as no-show: ${b.reference}`,
        body: `You didn't check in within ${NO_SHOW_AFTER_MINUTES} minutes, so bay ${b.bay.label} was released.`,
        data: { bookingId: b.id },
      });
    }

    const forgotten = await this.bookings.find({
      where: {
        status: BookingStatus.CHECKED_IN,
        endsAt: LessThan(new Date(now - AUTO_COMPLETE_AFTER_MINUTES * 60_000)),
      },
      select: { id: true },
      take: 200,
    });
    for (const f of forgotten)
      await this.checkOut(null, f.id).catch(() => null);

    if (stale.length || noShows.length || forgotten.length) {
      this.logger.log(
        `sweep: expired=${stale.length} noShow=${noShows.length} autoCompleted=${forgotten.length}`,
      );
    }
  }

  // ------------------------------------------------------------ maintenance hooks

  /** Holding bookings on a bay from now on, for outage handling. */
  upcomingOnBay(bayId: string) {
    return this.bookings
      .createQueryBuilder('b')
      .where('b.bayId = :bayId', { bayId })
      .andWhere('b.status IN (:...s)', { s: [...HOLDING_STATUSES] })
      .andWhere('b.endsAt > now()')
      .orderBy('b.startsAt')
      .getMany();
  }

  /**
   * Move a booking to an equivalent free bay in the same garage (same kind;
   * for charging, same connector and at least the same power). Returns the new
   * bay, or null when none is free.
   */
  async moveToEquivalentBay(bookingId: string): Promise<Bay | null> {
    const booking = await this.bookings.findOneOrFail({
      where: { id: bookingId },
      relations: { bay: true },
    });
    const candidates = await this.db
      .getRepository(Bay)
      .createQueryBuilder('bay')
      .where(
        'bay.garageId = :g AND bay.id <> :current AND bay.status = :active',
        {
          g: booking.garageId,
          current: booking.bayId,
          active: BayStatus.ACTIVE,
        },
      )
      .andWhere('bay.kind = :kind', { kind: booking.bay.kind })
      .andWhere(
        booking.bay.kind === BayKind.CHARGING
          ? 'bay.connector = :connector AND bay.powerKw >= :power'
          : '1=1',
        { connector: booking.bay.connector, power: booking.bay.powerKw },
      )
      .orderBy('bay.powerKw', 'ASC', 'NULLS FIRST')
      .getMany();

    for (const bay of candidates) {
      try {
        const moved = await this.db.transaction(async (m) => {
          if (await this.findClash(m, bay.id, booking.startsAt, booking.endsAt))
            return false;
          await m.update(Booking, booking.id, { bayId: bay.id });
          return true;
        });
        if (moved) {
          await this.availabilityChanged(booking.garageId, bay.id);
          return bay;
        }
      } catch (err) {
        if (pgCode(err) !== PG.EXCLUSION_VIOLATION) throw err; // lost a race, try the next bay
      }
    }
    return null;
  }

  // ------------------------------------------------------------ helpers

  private async availabilityChanged(garageId: string, bayId: string) {
    await this.cache.bump(CACHE_AVAILABILITY);
    this.realtime.broadcast('availability.changed', { garageId, bayId });
  }

  /** Totals for dashboards. */
  async stats(filter: { ownerId?: string } = {}) {
    const qb = this.bookings
      .createQueryBuilder('b')
      .select('b.status', 'status')
      .addSelect('count(*)::int', 'count')
      .groupBy('b.status');
    if (filter.ownerId)
      qb.innerJoin('b.garage', 'g').where('g.ownerId = :o', {
        o: filter.ownerId,
      });
    const rows = await qb.getRawMany<{
      status: BookingStatus;
      count: number;
    }>();
    return Object.fromEntries(rows.map((r) => [r.status, r.count]));
  }
}
