import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { OnEvent } from '@nestjs/event-emitter';

import { AuthEvents } from '../auth/auth.constants';
import type {
  PasswordResetRequestedEvent,
  RegisteredEvent,
} from '../auth/auth.constants';
import { UserRole } from '../users/user.enums';
import { MailService } from './mail/mail.service';
import { layout } from './mail/mail.templates';
import { NotificationsService } from './notifications.service';

const WELCOME: Record<string, string> = {
  [UserRole.DRIVER]:
    'Find a bay near you, book a time window and plug in when you arrive.',
  [UserRole.GARAGE_OWNER]:
    'List your garage, add parking and charging bays, and start earning once an admin approves the listing.',
  [UserRole.TECHNICIAN]:
    'An admin will review your skills shortly. Once approved you can pick up maintenance jobs near you.',
};

@Injectable()
export class AuthMailListener {
  constructor(
    private readonly mail: MailService,
    private readonly notifications: NotificationsService,
    private readonly config: ConfigService,
  ) {}

  @OnEvent(AuthEvents.Registered, { async: true, suppressErrors: true })
  async onRegistered(e: RegisteredEvent) {
    await this.mail.send(
      e.email,
      layout({
        subject: 'Welcome to ChargeHub',
        heading: `Welcome, ${e.fullName.split(' ')[0]}`,
        paragraphs: [WELCOME[e.role] ?? ''],
        action: {
          label: 'Open ChargeHub',
          url: this.config.getOrThrow('FRONTEND_URL'),
        },
      }),
    );
    if (e.role === (UserRole.TECHNICIAN as string)) {
      await this.notifications.notifyRole(UserRole.ADMIN, {
        type: 'technician.applied',
        title: 'New technician application',
        body: `${e.fullName} signed up as a technician and needs approval.`,
        data: { userId: e.userId },
      });
    }
  }

  @OnEvent(AuthEvents.PasswordResetRequested, {
    async: true,
    suppressErrors: true,
  })
  async onReset(e: PasswordResetRequestedEvent) {
    await this.mail.send(
      e.email,
      layout({
        subject: 'Reset your ChargeHub password',
        heading: 'Reset your password',
        paragraphs: [
          `Hi ${e.fullName.split(' ')[0]}, we received a request to reset your password.`,
          'The link below works once and expires in 30 minutes.',
        ],
        action: { label: 'Choose a new password', url: e.resetUrl },
        footnote: 'If you did not ask for this, you can ignore this email.',
      }),
    );
  }

  @OnEvent(AuthEvents.PasswordChanged, { async: true, suppressErrors: true })
  async onPasswordChanged(e: { userId: string }) {
    await this.notifications.notify(e.userId, {
      type: 'account.password_changed',
      title: 'Password changed',
      body: 'Your password was reset and all other sessions were signed out.',
      email: true,
    });
  }
}
