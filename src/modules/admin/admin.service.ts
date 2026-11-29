import { Injectable } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';

import { paginate } from '../../common/dto/pagination.dto';
import { rawQuery } from '../../database/raw-query';
import { CacheService } from '../../redis/cache.service';
import { AuthService } from '../auth/auth.service';
import { NotificationsService } from '../notifications/notifications.service';
import { UserRole, UserStatus } from '../users/user.enums';
import { UsersService } from '../users/users.service';
import { AuditQuery, CreateUserByAdminDto } from './dto/admin.dto';
import { AuditLog } from './entities/audit-log.entity';

export const CACHE_ADMIN = 'admin-overview';

@Injectable()
export class AdminService {
  constructor(
    @InjectDataSource() private readonly db: DataSource,
    @InjectRepository(AuditLog) private readonly audit: Repository<AuditLog>,
    private readonly users: UsersService,
    private readonly auth: AuthService,
    private readonly cache: CacheService,
    private readonly notifications: NotificationsService,
  ) {}

  /**
   * One round trip of aggregate SQL for the operations dashboard, cached for a
   * minute: what needs attention now, and how the marketplace is doing.
   */
  overview() {
    return this.cache.getOrSet(CACHE_ADMIN, 'overview', 60, async () => {
      const q = <T>(sql: string) => rawQuery<T>(this.db, sql);
      const [queues, users, garages, money, daily, ticketsBySeverity] =
        await Promise.all([
          q<Record<string, number>>(`
          SELECT
            (SELECT count(*) FROM payments WHERE status = 'AWAITING_VERIFICATION')::int AS payments_to_verify,
            (SELECT count(*) FROM payments WHERE status = 'CAPTURED')::int AS payments_to_reconcile,
            (SELECT count(*) FROM payments WHERE status = 'REFUND_PENDING')::int AS refunds_pending,
            (SELECT count(*) FROM payouts WHERE status = 'REQUESTED')::int AS payouts_requested,
            (SELECT count(*) FROM garages WHERE status = 'PENDING_REVIEW')::int AS garages_to_review,
            (SELECT count(*) FROM users WHERE role = 'TECHNICIAN' AND status = 'PENDING_APPROVAL')::int AS technicians_to_approve,
            (SELECT count(*) FROM maintenance_tickets WHERE status = 'OPEN')::int AS tickets_unassigned,
            (SELECT count(*) FROM bays WHERE status = 'OUT_OF_SERVICE')::int AS bays_out_of_service`),
          q<{ role: string; status: string; count: number }>(
            `SELECT role, status, count(*)::int AS count FROM users GROUP BY role, status`,
          ),
          q<{ status: string; count: number }>(
            `SELECT status, count(*)::int AS count FROM garages GROUP BY status`,
          ),
          q<Record<string, number>>(`
          SELECT
            coalesce(sum(b.amount - coalesce(p.refunded_amount, 0)) FILTER (WHERE p.status IN ('CAPTURED','VERIFIED','PARTIALLY_REFUNDED')), 0)::float AS gmv_30d,
            coalesce(sum(b.platform_fee) FILTER (WHERE p.status IN ('CAPTURED','VERIFIED')), 0)::float AS fees_30d,
            count(*) FILTER (WHERE b.status IN ('CONFIRMED','CHECKED_IN','COMPLETED','NO_SHOW'))::int AS paid_bookings_30d,
            count(*) FILTER (WHERE b.status = 'CANCELLED')::int AS cancelled_30d,
            count(*) FILTER (WHERE b.status = 'NO_SHOW')::int AS no_shows_30d
          FROM bookings b
          LEFT JOIN payments p ON p.booking_id = b.id AND p.status IN ('CAPTURED','VERIFIED','PARTIALLY_REFUNDED','REFUNDED')
          WHERE b.created_at > now() - interval '30 days'`),
          q<{ day: string; bookings: number; revenue: number }>(`
          SELECT to_char(d.day, 'YYYY-MM-DD') AS day,
                 count(b.id)::int AS bookings,
                 coalesce(sum(b.amount) FILTER (WHERE b.status IN ('CONFIRMED','CHECKED_IN','COMPLETED','NO_SHOW')), 0)::float AS revenue
            FROM generate_series((now() AT TIME ZONE 'Asia/Dhaka')::date - 13, (now() AT TIME ZONE 'Asia/Dhaka')::date, interval '1 day') AS d(day)
            LEFT JOIN bookings b ON (b.created_at AT TIME ZONE 'Asia/Dhaka')::date = d.day
           GROUP BY d.day ORDER BY d.day`),
          q<{ severity: string; count: number }>(`
          SELECT severity, count(*)::int AS count FROM maintenance_tickets
           WHERE status IN ('OPEN','ASSIGNED','IN_PROGRESS','ON_HOLD') GROUP BY severity`),
        ]);
      return {
        generatedAt: new Date(),
        queues: queues[0],
        users,
        garages: Object.fromEntries(garages.map((g) => [g.status, g.count])),
        last30Days: money[0],
        daily,
        activeTicketsBySeverity: Object.fromEntries(
          ticketsBySeverity.map((t) => [t.severity, t.count]),
        ),
      };
    });
  }

  async createUser(dto: CreateUserByAdminDto) {
    const user = await this.users.create(dto, { byAdmin: true });
    await this.cache.bump(CACHE_ADMIN);
    return this.users.getById(user.id);
  }

  async setStatus(
    actorId: string,
    id: string,
    status: UserStatus,
    reason: string | null,
  ) {
    const before = await this.users.getById(id);
    const user = await this.users.setStatus(id, status, reason, actorId);
    if (status === UserStatus.SUSPENDED) await this.auth.logoutEverywhere(id);
    await this.cache.bump(CACHE_ADMIN);

    if (
      before.status === UserStatus.PENDING_APPROVAL &&
      status === UserStatus.ACTIVE &&
      user.role === UserRole.TECHNICIAN
    ) {
      await this.notifications.notify(id, {
        type: 'account.approved',
        title: 'You are approved',
        body: 'Your technician profile was verified. Open the job board to pick up maintenance work near you.',
        email: true,
      });
    } else if (status === UserStatus.SUSPENDED) {
      await this.notifications.notify(id, {
        type: 'account.suspended',
        title: 'Account suspended',
        body: reason ?? 'Contact support for details.',
        email: true,
      });
    }
    return user;
  }

  async auditLogs(query: AuditQuery) {
    const qb = this.audit
      .createQueryBuilder('a')
      .leftJoinAndMapOne('a.actor', 'users', 'u', 'u.id = a.actorId')
      .orderBy('a.createdAt', 'DESC')
      .skip(query.skip)
      .take(query.pageSize);
    if (query.entityType)
      qb.andWhere('a.entityType = :t', { t: query.entityType });
    if (query.entityId) qb.andWhere('a.entityId = :e', { e: query.entityId });
    if (query.actorId) qb.andWhere('a.actorId = :a', { a: query.actorId });
    if (query.action) qb.andWhere('a.action = :ac', { ac: query.action });
    const [items, total] = await qb.getManyAndCount();
    return paginate(
      items.map((i) => {
        const actor = (
          i as AuditLog & {
            actor?: { id: string; fullName: string; email: string };
          }
        ).actor;
        return {
          ...i,
          actor: actor
            ? { id: actor.id, fullName: actor.fullName, email: actor.email }
            : null,
        };
      }),
      total,
      query,
    );
  }
}
