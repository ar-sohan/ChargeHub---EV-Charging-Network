import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, Repository } from 'typeorm';

import { paginate, PaginationQueryDto } from '../../common/dto/pagination.dto';
import { User } from '../users/entities/user.entity';
import { UserRole, UserStatus } from '../users/user.enums';
import { Notification } from './entities/notification.entity';
import { MailService } from './mail/mail.service';
import { layout } from './mail/mail.templates';
import { RealtimeGateway } from './realtime.gateway';

export interface NotifyInput {
  type: string;
  title: string;
  body: string;
  data?: Record<string, unknown>;
  /** Also send an email with the same content (and an optional button). */
  email?: { action?: { label: string; url: string } } | boolean;
}

/**
 * The single entry point other modules use to tell people something happened:
 * stores an in-app notification, pushes it over the socket instantly and,
 * when asked, queues an email.
 */
@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    @InjectRepository(Notification)
    private readonly repo: Repository<Notification>,
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly gateway: RealtimeGateway,
    private readonly mail: MailService,
  ) {}

  async notify(userIds: string | string[], input: NotifyInput) {
    const ids = [
      ...new Set(Array.isArray(userIds) ? userIds : [userIds]),
    ].filter(Boolean);
    if (!ids.length) return [];
    try {
      const rows = await this.repo.save(
        ids.map((userId) =>
          this.repo.create({
            userId,
            type: input.type,
            title: input.title,
            body: input.body,
            data: input.data ?? {},
          }),
        ),
      );
      for (const row of rows)
        this.gateway.toUsers([row.userId], 'notification', row);
      if (input.email) await this.email(ids, input);
      return rows;
    } catch (err: unknown) {
      // Notifications are best-effort: never fail the business action that triggered them.
      this.logger.error(
        { err, type: input.type },
        'failed to deliver notification',
      );
      return [];
    }
  }

  async notifyRole(role: UserRole, input: NotifyInput) {
    const recipients = await this.users.find({
      where: { role, status: UserStatus.ACTIVE },
      select: { id: true },
    });
    return this.notify(
      recipients.map((r) => r.id),
      input,
    );
  }

  private async email(userIds: string[], input: NotifyInput) {
    const recipients = await this.users.find({
      where: { id: In(userIds) },
      select: { id: true, email: true, fullName: true },
    });
    const action =
      typeof input.email === 'object' ? input.email.action : undefined;
    for (const r of recipients) {
      await this.mail.send(
        r.email,
        layout({
          subject: input.title,
          heading: input.title,
          paragraphs: [`Hi ${r.fullName.split(' ')[0]},`, input.body],
          action,
        }),
      );
    }
  }

  async list(userId: string, query: PaginationQueryDto & { unread?: boolean }) {
    const [items, total] = await this.repo.findAndCount({
      where: { userId, ...(query.unread ? { readAt: IsNull() } : {}) },
      order: { createdAt: 'DESC' },
      skip: query.skip,
      take: query.pageSize,
    });
    return paginate(items, total, query);
  }

  async unreadCount(userId: string) {
    return {
      count: await this.repo.count({ where: { userId, readAt: IsNull() } }),
    };
  }

  async markRead(userId: string, id: string) {
    const res = await this.repo.update(
      { id, userId, readAt: IsNull() },
      { readAt: new Date() },
    );
    if (!res.affected && !(await this.repo.exists({ where: { id, userId } }))) {
      throw new NotFoundException('Notification not found');
    }
  }

  async markAllRead(userId: string) {
    await this.repo.update(
      { userId, readAt: IsNull() },
      { readAt: new Date() },
    );
  }
}
