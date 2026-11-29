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
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import type { Queue } from 'bullmq';
import { DataSource, In, LessThan, Repository } from 'typeorm';

import { paginate } from '../../common/dto/pagination.dto';
import { rawQuery } from '../../database/raw-query';
import { formatWindow } from '../../common/time/format';
import { AuthUser } from '../auth/decorators/auth.decorators';
import { BookingStatus } from '../bookings/booking.enums';
import { BookingsService } from '../bookings/bookings.service';
import { Booking } from '../bookings/entities/booking.entity';
import { Bay } from '../garages/entities/bay.entity';
import { Garage } from '../garages/entities/garage.entity';
import { BayStatus, GarageStatus } from '../garages/garage.enums';
import { GaragesService } from '../garages/garages.service';
import { NotificationsService } from '../notifications/notifications.service';
import { User } from '../users/entities/user.entity';
import { UserRole, UserStatus } from '../users/user.enums';
import {
  AssignTicketDto,
  BoardQuery,
  CreateTicketDto,
  ListTicketsQuery,
  ResolveTicketDto,
} from './dto/maintenance.dto';
import { MaintenanceTicket, TicketEvent } from './entities/ticket.entity';
import {
  ACTIVE_TICKET_STATUSES,
  AUTO_CLOSE_HOURS,
  OFFLINE_SEVERITIES,
  TICKET_TRANSITIONS,
  TicketEventKind,
  TicketSeverity,
  TicketStatus,
  TicketType,
} from './maintenance.enums';

export const MAINTENANCE_QUEUE = 'maintenance';
const ticketRef = () =>
  `MT-${randomBytes(4).toString('hex').toUpperCase().slice(0, 6)}`;

@Injectable()
export class MaintenanceService implements OnModuleInit {
  private readonly logger = new Logger(MaintenanceService.name);

  constructor(
    @InjectRepository(MaintenanceTicket)
    private readonly tickets: Repository<MaintenanceTicket>,
    @InjectRepository(TicketEvent)
    private readonly events: Repository<TicketEvent>,
    @InjectRepository(Bay) private readonly bays: Repository<Bay>,
    @InjectRepository(Garage) private readonly garagesRepo: Repository<Garage>,
    @InjectRepository(Booking)
    private readonly bookingsRepo: Repository<Booking>,
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectDataSource() private readonly db: DataSource,
    @InjectQueue(MAINTENANCE_QUEUE) private readonly queue: Queue,
    private readonly garages: GaragesService,
    private readonly bookings: BookingsService,
    private readonly notifications: NotificationsService,
  ) {}

  async onModuleInit() {
    await this.queue.upsertJobScheduler(
      'auto-close',
      { every: 3_600_000 },
      { name: 'auto-close' },
    );
  }

  // ------------------------------------------------------------ report

  async create(actor: AuthUser, dto: CreateTicketDto) {
    const garage = await this.garagesRepo.findOneBy({ id: dto.garageId });
    if (!garage) throw new NotFoundException('Garage not found');
    const bay = dto.bayId
      ? await this.bays.findOneBy({ id: dto.bayId, garageId: garage.id })
      : null;
    if (dto.bayId && !bay)
      throw new NotFoundException('Bay not found in this garage');

    if (actor.role === UserRole.GARAGE_OWNER && garage.ownerId !== actor.id) {
      throw new ForbiddenException(
        'You can only raise tickets for your own garages',
      );
    }
    if (actor.role === UserRole.DRIVER) {
      if (dto.type !== TicketType.FAULT)
        throw new ForbiddenException('Drivers can report faults only');
      // Only drivers who actually used (or are about to use) this garage may report.
      const used = await this.bookingsRepo
        .createQueryBuilder('b')
        .where('b.driverId = :d AND b.garageId = :g', {
          d: actor.id,
          g: garage.id,
        })
        .andWhere("b.startsAt > now() - interval '30 days'")
        .getExists();
      if (!used)
        throw new ForbiddenException(
          'Report faults from one of your bookings at this garage',
        );
    }
    if (actor.role === UserRole.TECHNICIAN && dto.type === TicketType.UPGRADE) {
      throw new ForbiddenException('Upgrades are requested by garage owners');
    }

    // Drivers can flag but only owners/admins/technicians decide to pull a bay; severe faults always do.
    const canDecide = actor.role !== UserRole.DRIVER;
    const takeOffline = Boolean(
      bay &&
      dto.type === TicketType.FAULT &&
      (OFFLINE_SEVERITIES.includes(dto.severity) ||
        (canDecide && dto.takeBayOffline)),
    );

    const ticket = await this.tickets.save(
      this.tickets.create({
        reference: ticketRef(),
        garageId: garage.id,
        bayId: bay?.id ?? null,
        type: dto.type,
        category: dto.category,
        severity: dto.severity,
        title: dto.title,
        description: dto.description,
        photos: dto.photos ?? [],
        reportedById: actor.id,
        reporterRole: actor.role,
        takesBayOffline: takeOffline,
        expectedBackAt: dto.expectedBackAt
          ? new Date(dto.expectedBackAt)
          : null,
      }),
    );
    await this.log(
      ticket.id,
      actor.id,
      TicketEventKind.CREATED,
      TicketStatus.OPEN,
      dto.description,
    );

    if (takeOffline && bay) await this.takeBayOffline(ticket, bay, garage);

    const summary = `${garage.name}${bay ? `, bay ${bay.label}` : ''}: ${dto.title}`;
    if (garage.ownerId !== actor.id) {
      await this.notifications.notify(garage.ownerId, {
        type: 'ticket.created',
        title: `${dto.severity === TicketSeverity.CRITICAL ? 'Critical fault' : 'Issue reported'} ${ticket.reference}`,
        body:
          summary +
          (takeOffline ? '. The bay is offline until it is fixed.' : ''),
        data: { ticketId: ticket.id, garageId: garage.id },
        email: OFFLINE_SEVERITIES.includes(dto.severity),
      });
    }
    await this.notifications.notifyRole(UserRole.ADMIN, {
      type: 'ticket.created',
      title: `New ${dto.severity.toLowerCase()} ticket ${ticket.reference}`,
      body: summary,
      data: { ticketId: ticket.id },
    });
    return this.get(actor, ticket.id);
  }

  /**
   * Bay goes OUT_OF_SERVICE. Bookings during the outage are moved to an
   * equivalent free bay when possible, otherwise cancelled with a full refund.
   */
  private async takeBayOffline(
    ticket: MaintenanceTicket,
    bay: Bay,
    garage: Garage,
  ) {
    await this.bays.update(bay.id, { status: BayStatus.OUT_OF_SERVICE });
    await this.garages.invalidate();
    await this.log(
      ticket.id,
      null,
      TicketEventKind.BAY_OFFLINE,
      null,
      `Bay ${bay.label} taken offline`,
    );

    const affected = (await this.bookings.upcomingOnBay(bay.id)).filter(
      (b) => !ticket.expectedBackAt || b.startsAt < ticket.expectedBackAt,
    );
    for (const booking of affected) {
      if (booking.status === BookingStatus.CHECKED_IN) continue; // car is already parked; owner handles on site
      const when = formatWindow(
        booking.startsAt,
        booking.endsAt,
        garage.timezone,
      );
      const moved = await this.bookings.moveToEquivalentBay(booking.id);
      if (moved) {
        await this.log(
          ticket.id,
          null,
          TicketEventKind.BOOKING_MOVED,
          null,
          `${booking.reference} -> bay ${moved.label}`,
        );
        await this.notifications.notify(booking.driverId, {
          type: 'booking.moved',
          title: `Your bay changed to ${moved.label}`,
          body: `Bay ${bay.label} at ${garage.name} is under maintenance, so ${booking.reference} (${when}) now uses bay ${moved.label}. Same price, nothing to do.`,
          data: { bookingId: booking.id },
          email: true,
        });
      } else {
        await this.bookings.cancelBySystem(
          booking.id,
          `Bay ${bay.label} is under maintenance`,
        );
        await this.log(
          ticket.id,
          null,
          TicketEventKind.BOOKING_CANCELLED,
          null,
          `${booking.reference} cancelled, refunded in full`,
        );
      }
    }
  }

  /** Bay comes back once no other active ticket is holding it down. */
  private async maybeBringBayOnline(ticket: MaintenanceTicket) {
    if (!ticket.bayId || !ticket.takesBayOffline) return;
    await this.tickets.update(ticket.id, { takesBayOffline: false });
    const stillDown = await this.tickets.exists({
      where: {
        bayId: ticket.bayId,
        takesBayOffline: true,
        status: In(ACTIVE_TICKET_STATUSES),
      },
    });
    if (stillDown) return;
    await this.bays.update(
      { id: ticket.bayId, status: BayStatus.OUT_OF_SERVICE },
      { status: BayStatus.ACTIVE },
    );
    await this.garages.invalidate();
    await this.log(
      ticket.id,
      null,
      TicketEventKind.BAY_ONLINE,
      null,
      'Bay back in service',
    );
  }

  // ------------------------------------------------------------ workflow

  private async move(
    ticket: MaintenanceTicket,
    to: TicketStatus,
    actorId: string | null,
    patch: Partial<MaintenanceTicket> = {},
    note?: string,
  ) {
    if (!TICKET_TRANSITIONS[ticket.status].includes(to)) {
      throw new ConflictException(
        `A ${ticket.status.toLowerCase().replace('_', ' ')} ticket cannot move to ${to.toLowerCase().replace('_', ' ')}`,
      );
    }
    const res = await this.tickets.update(
      { id: ticket.id, status: ticket.status },
      { ...patch, status: to },
    );
    if (!res.affected)
      throw new ConflictException(
        'Ticket changed in the meantime, refresh and retry',
      );
    await this.log(
      ticket.id,
      actorId,
      TicketEventKind.STATUS,
      to,
      note ?? null,
    );
    return { ...ticket, ...patch, status: to };
  }

  async assign(admin: AuthUser, id: string, dto: AssignTicketDto) {
    const ticket = await this.load(id);
    const tech = await this.users.findOneBy({
      id: dto.technicianId,
      role: UserRole.TECHNICIAN,
      status: UserStatus.ACTIVE,
    });
    if (!tech)
      throw new BadRequestException('Choose an approved, active technician');
    if (ticket.status === TicketStatus.ASSIGNED) {
      // Reassignment before work started: swap the technician, keep the status.
      const res = await this.tickets.update(
        { id, status: TicketStatus.ASSIGNED },
        { technicianId: tech.id, assignedAt: new Date() },
      );
      if (!res.affected)
        throw new ConflictException(
          'Ticket changed in the meantime, refresh and retry',
        );
    } else {
      await this.move(ticket, TicketStatus.ASSIGNED, admin.id, {
        technicianId: tech.id,
        assignedAt: new Date(),
      });
    }
    await this.log(
      id,
      admin.id,
      TicketEventKind.ASSIGNED,
      null,
      `Assigned to ${tech.fullName}${dto.note ? `: ${dto.note}` : ''}`,
    );
    await this.notifyTechnicianAssigned(ticket, tech.id);
    return this.get(admin, id);
  }

  async claim(tech: AuthUser, id: string) {
    const ticket = await this.load(id);
    if (ticket.status !== TicketStatus.OPEN)
      throw new ConflictException('Someone already took this job');
    await this.move(
      ticket,
      TicketStatus.ASSIGNED,
      tech.id,
      { technicianId: tech.id, assignedAt: new Date() },
      'Claimed from the job board',
    );
    await this.notifications.notify(ticket.garage.ownerId, {
      type: 'ticket.assigned',
      title: `Technician on ${ticket.reference}`,
      body: `A technician picked up "${ticket.title}" and will contact you.`,
      data: { ticketId: id },
    });
    return this.get(tech, id);
  }

  async release(tech: AuthUser, id: string, note?: string) {
    const ticket = await this.loadAssigned(tech, id);
    await this.move(
      ticket,
      TicketStatus.OPEN,
      tech.id,
      { technicianId: null, assignedAt: null },
      note ?? 'Released back to the board',
    );
    return this.get(tech, id);
  }

  async start(tech: AuthUser, id: string) {
    const ticket = await this.loadAssigned(tech, id);
    const next = await this.move(ticket, TicketStatus.IN_PROGRESS, tech.id, {
      startedAt: ticket.startedAt ?? new Date(),
    });
    await this.notifyWatchers(
      next,
      'ticket.in_progress',
      `Work started on ${ticket.reference}`,
      `"${ticket.title}" is being worked on.`,
    );
    return this.get(tech, id);
  }

  async hold(tech: AuthUser, id: string, note: string) {
    const ticket = await this.loadAssigned(tech, id);
    await this.move(ticket, TicketStatus.ON_HOLD, tech.id, {}, note);
    await this.notifyWatchers(
      ticket,
      'ticket.on_hold',
      `${ticket.reference} on hold`,
      note,
    );
    return this.get(tech, id);
  }

  async resolve(tech: AuthUser, id: string, dto: ResolveTicketDto) {
    const ticket = await this.loadAssigned(tech, id);
    if (ticket.type === TicketType.INSPECTION && !dto.checklist?.length) {
      throw new BadRequestException('Inspections need the completed checklist');
    }
    const next = await this.move(
      ticket,
      TicketStatus.RESOLVED,
      tech.id,
      {
        resolvedAt: new Date(),
        resolutionNote: dto.resolutionNote,
        partsUsed: dto.partsUsed ?? [],
        laborHours: dto.laborHours ?? null,
        checklist: dto.checklist ?? null,
      },
      dto.resolutionNote,
    );
    await this.maybeBringBayOnline(next);
    await this.notifyWatchers(
      next,
      'ticket.resolved',
      `${ticket.reference} resolved`,
      `${dto.resolutionNote}${next.takesBayOffline ? ' The bay is back in service.' : ''} Please confirm or reopen within ${AUTO_CLOSE_HOURS} hours.`,
      true,
    );
    return this.get(tech, id);
  }

  async note(actor: AuthUser, id: string, note: string) {
    await this.get(actor, id); // access check
    await this.log(id, actor.id, TicketEventKind.NOTE, null, note);
    return this.get(actor, id);
  }

  /** Owner/admin confirms the fix. */
  async close(actor: AuthUser, id: string, note?: string) {
    const ticket = await this.loadManaged(actor, id);
    await this.move(
      ticket,
      TicketStatus.CLOSED,
      actor.id,
      { closedAt: new Date() },
      note ?? 'Fix confirmed',
    );
    if (ticket.technicianId) {
      await this.notifications.notify(ticket.technicianId, {
        type: 'ticket.closed',
        title: `${ticket.reference} closed`,
        body: 'The owner confirmed your fix. Nice work.',
        data: { ticketId: id },
      });
    }
    return this.get(actor, id);
  }

  /** Owner/admin says it is not fixed. */
  async reopen(actor: AuthUser, id: string, note: string) {
    const ticket = await this.loadManaged(actor, id);
    await this.move(
      ticket,
      TicketStatus.IN_PROGRESS,
      actor.id,
      { resolvedAt: null },
      note,
    );
    if (ticket.technicianId) {
      await this.notifications.notify(ticket.technicianId, {
        type: 'ticket.reopened',
        title: `${ticket.reference} reopened`,
        body: note,
        data: { ticketId: id },
        email: true,
      });
    }
    return this.get(actor, id);
  }

  async cancel(actor: AuthUser, id: string, note?: string) {
    const ticket = await this.load(id);
    const mayCancel =
      actor.role === UserRole.ADMIN ||
      ticket.reportedById === actor.id ||
      (actor.role === UserRole.GARAGE_OWNER &&
        ticket.garage.ownerId === actor.id);
    if (!mayCancel)
      throw new ForbiddenException(
        'Only the reporter, owner or an admin can cancel',
      );
    const next = await this.move(
      ticket,
      TicketStatus.CANCELLED,
      actor.id,
      { closedAt: new Date() },
      note,
    );
    await this.maybeBringBayOnline(next);
    return this.get(actor, id);
  }

  async autoClose() {
    const stale = await this.tickets.find({
      where: {
        status: TicketStatus.RESOLVED,
        resolvedAt: LessThan(
          new Date(Date.now() - AUTO_CLOSE_HOURS * 3_600_000),
        ),
      },
      take: 200,
    });
    for (const t of stale) {
      await this.move(
        t,
        TicketStatus.CLOSED,
        null,
        { closedAt: new Date() },
        'Closed automatically',
      ).catch(() => null);
    }
    if (stale.length)
      this.logger.log(`auto-closed ${stale.length} resolved ticket(s)`);
  }

  // ------------------------------------------------------------ reads

  private baseQuery() {
    return (
      this.tickets
        .createQueryBuilder('t')
        .innerJoin('t.garage', 'g')
        .addSelect([
          'g.id',
          'g.name',
          'g.area',
          'g.addressLine',
          'g.latitude',
          'g.longitude',
          'g.ownerId',
          'g.contactPhone',
        ])
        .leftJoin('t.bay', 'bay')
        .addSelect([
          'bay.id',
          'bay.label',
          'bay.kind',
          'bay.connector',
          'bay.powerKw',
          'bay.status',
        ])
        .leftJoin('t.technician', 'tech')
        .addSelect(['tech.id', 'tech.fullName', 'tech.phone'])
        .innerJoin('t.reportedBy', 'rep')
        .addSelect(['rep.id', 'rep.fullName'])
        // Selected (not just ordered) so TypeORM can paginate joined rows by it.
        .addSelect(
          `CASE t.severity WHEN 'CRITICAL' THEN 0 WHEN 'HIGH' THEN 1 WHEN 'MEDIUM' THEN 2 ELSE 3 END`,
          'severity_rank',
        )
    );
  }

  async list(actor: AuthUser, query: ListTicketsQuery) {
    const qb = this.baseQuery().skip(query.skip).take(query.pageSize);
    switch (actor.role) {
      case UserRole.DRIVER:
        qb.andWhere('t.reportedById = :me', { me: actor.id });
        break;
      case UserRole.GARAGE_OWNER:
        qb.andWhere('g.ownerId = :me', { me: actor.id });
        break;
      case UserRole.TECHNICIAN:
        qb.andWhere('t.technicianId = :me', { me: actor.id });
        break;
    }
    if (query.status)
      qb.andWhere('t.status = :status', { status: query.status });
    if (query.active)
      qb.andWhere('t.status IN (:...active)', {
        active: ACTIVE_TICKET_STATUSES,
      });
    if (query.severity)
      qb.andWhere('t.severity = :sev', { sev: query.severity });
    if (query.type) qb.andWhere('t.type = :type', { type: query.type });
    if (query.garageId)
      qb.andWhere('t.garageId = :garageId', { garageId: query.garageId });
    // Most urgent first, then oldest.
    if (query.active || query.status) {
      qb.orderBy('severity_rank', 'ASC').addOrderBy('t.createdAt', 'ASC');
    } else {
      qb.orderBy('t.updatedAt', 'DESC');
    }
    const [items, total] = await qb.getManyAndCount();
    return paginate(items, total, query);
  }

  /** Open jobs for approved technicians, nearest first when a location is given. */
  async board(query: BoardQuery) {
    const qb = this.baseQuery()
      .where('t.status = :open', { open: TicketStatus.OPEN })
      .andWhere('g.status IN (:...gs)', {
        gs: [
          GarageStatus.ACTIVE,
          GarageStatus.PENDING_REVIEW,
          GarageStatus.SUSPENDED,
        ],
      })
      .skip(query.skip)
      .take(query.pageSize);
    if (query.lat !== undefined && query.lng !== undefined) {
      qb.addSelect(
        `(6371 * acos(least(1, cos(radians(:lat)) * cos(radians(g.latitude)) * cos(radians(g.longitude) - radians(:lng)) + sin(radians(:lat)) * sin(radians(g.latitude)))))`,
        'distance',
      )
        .setParameters({ lat: query.lat, lng: query.lng })
        .orderBy('distance', 'ASC');
    } else {
      qb.orderBy('severity_rank', 'ASC').addOrderBy('t.createdAt', 'ASC');
    }
    const [items, total] = await qb.getManyAndCount();
    return paginate(items, total, query);
  }

  async get(actor: AuthUser, id: string) {
    const ticket = await this.baseQuery().where('t.id = :id', { id }).getOne();
    if (!ticket) throw new NotFoundException('Ticket not found');
    const visible =
      actor.role === UserRole.ADMIN ||
      ticket.reportedById === actor.id ||
      ticket.technicianId === actor.id ||
      (actor.role === UserRole.GARAGE_OWNER &&
        ticket.garage.ownerId === actor.id) ||
      (actor.role === UserRole.TECHNICIAN &&
        ticket.status === TicketStatus.OPEN);
    if (!visible) throw new NotFoundException('Ticket not found');
    const events = await this.events.find({
      where: { ticketId: id },
      relations: { actor: true },
      order: { createdAt: 'ASC' },
    });
    return {
      ...ticket,
      events: events.map((e) => ({
        id: e.id,
        kind: e.kind,
        toStatus: e.toStatus,
        note: e.note,
        createdAt: e.createdAt,
        actor: e.actor
          ? { id: e.actor.id, fullName: e.actor.fullName, role: e.actor.role }
          : null,
      })),
    };
  }

  async technicianStats(technicianId: string) {
    const [row] = await rawQuery<{
      completed: number;
      active: number;
      avg_hours: number;
    }>(
      this.db,
      `SELECT count(*) FILTER (WHERE status IN ('RESOLVED','CLOSED'))::int AS completed,
              count(*) FILTER (WHERE status IN ('ASSIGNED','IN_PROGRESS','ON_HOLD'))::int AS active,
              coalesce(avg(extract(epoch FROM resolved_at - assigned_at) / 3600) FILTER (WHERE resolved_at IS NOT NULL), 0)::float AS avg_hours
         FROM maintenance_tickets WHERE technician_id = $1`,
      [technicianId],
    );
    return {
      completed: row.completed,
      active: row.active,
      averageResolutionHours: Math.round(row.avg_hours * 10) / 10,
    };
  }

  countActive() {
    return this.tickets.count({
      where: { status: In(ACTIVE_TICKET_STATUSES) },
    });
  }

  // ------------------------------------------------------------ helpers

  private async load(id: string) {
    const t = await this.tickets.findOne({
      where: { id },
      relations: { garage: true },
    });
    if (!t) throw new NotFoundException('Ticket not found');
    return t;
  }

  private async loadAssigned(tech: AuthUser, id: string) {
    const t = await this.load(id);
    if (t.technicianId !== tech.id)
      throw new ForbiddenException('This job is assigned to someone else');
    return t;
  }

  private async loadManaged(actor: AuthUser, id: string) {
    const t = await this.load(id);
    if (actor.role !== UserRole.ADMIN && t.garage.ownerId !== actor.id) {
      throw new ForbiddenException(
        'Only the garage owner or an admin can do this',
      );
    }
    return t;
  }

  private log(
    ticketId: string,
    actorId: string | null,
    kind: TicketEventKind,
    toStatus: TicketStatus | null,
    note: string | null,
  ) {
    return this.events.insert({ ticketId, actorId, kind, toStatus, note });
  }

  private async notifyTechnicianAssigned(
    ticket: MaintenanceTicket,
    technicianId: string,
  ) {
    await this.notifications.notify(technicianId, {
      type: 'ticket.assigned',
      title: `New job ${ticket.reference} (${ticket.severity.toLowerCase()})`,
      body: `${ticket.garage.name}, ${ticket.garage.addressLine}: ${ticket.title}`,
      data: { ticketId: ticket.id },
      email: true,
    });
  }

  private async notifyWatchers(
    ticket: MaintenanceTicket,
    type: string,
    title: string,
    body: string,
    email = false,
  ) {
    const garage =
      ticket.garage ??
      (await this.garagesRepo.findOneByOrFail({ id: ticket.garageId }));
    await this.notifications.notify(
      [garage.ownerId, ticket.reportedById].filter(
        (id) => id !== ticket.technicianId,
      ),
      {
        type,
        title,
        body,
        data: { ticketId: ticket.id },
        email,
      },
    );
  }
}
