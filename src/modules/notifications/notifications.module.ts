import { BullModule } from '@nestjs/bullmq';
import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { UsersModule } from '../users/users.module';
import { AuthMailListener } from './auth-mail.listener';
import { Notification } from './entities/notification.entity';
import { MAIL_QUEUE, MailProcessor, MailService } from './mail/mail.service';
import { NotificationsController } from './notifications.controller';
import { NotificationsService } from './notifications.service';
import { RealtimeGateway } from './realtime.gateway';

@Global()
@Module({
  imports: [
    UsersModule,
    TypeOrmModule.forFeature([Notification]),
    BullModule.registerQueue({ name: MAIL_QUEUE }),
  ],
  controllers: [NotificationsController],
  providers: [
    NotificationsService,
    RealtimeGateway,
    MailService,
    MailProcessor,
    AuthMailListener,
  ],
  exports: [NotificationsService, RealtimeGateway, MailService],
})
export class NotificationsModule {}
