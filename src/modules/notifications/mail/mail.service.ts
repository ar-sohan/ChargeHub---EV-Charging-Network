import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Job, Queue } from 'bullmq';
import { createTransport, Transporter } from 'nodemailer';

import type { MailContent } from './mail.templates';

export const MAIL_QUEUE = 'mail';

export interface MailJob extends MailContent {
  to: string;
}

/** Producer: callers enqueue and return immediately; SMTP latency never blocks a request. */
@Injectable()
export class MailService {
  constructor(
    @InjectQueue(MAIL_QUEUE) private readonly queue: Queue<MailJob>,
  ) {}

  async send(to: string, content: MailContent) {
    await this.queue.add('send', { to, ...content });
  }
}

/** Consumer: retries with backoff (configured on the queue root) when SMTP fails. */
@Processor(MAIL_QUEUE, { concurrency: 5 })
export class MailProcessor extends WorkerHost {
  private readonly logger = new Logger(MailProcessor.name);
  private readonly transport: Transporter;
  private readonly from: string;
  private readonly dryRun: boolean;

  constructor(config: ConfigService) {
    super();
    const host = config.get<string>('MAIL_HOST');
    this.dryRun = !host;
    this.from =
      config.get<string>('MAIL_FROM') ?? 'ChargeHub <no-reply@chargehub.local>';
    this.transport = host
      ? createTransport({
          host,
          port: config.get<number>('MAIL_PORT') ?? 587,
          secure: config.get<number>('MAIL_PORT') === 465,
          auth: {
            user: config.get<string>('MAIL_USER'),
            pass: config.get<string>('MAIL_PASS'),
          },
        })
      : createTransport({ jsonTransport: true });
  }

  async process(job: Job<MailJob>) {
    const { to, subject, html, text } = job.data;
    await this.transport.sendMail({ from: this.from, to, subject, html, text });
    if (this.dryRun) {
      // No SMTP configured (local dev): log instead so links like password resets are usable.
      this.logger.log(`[mail:dry-run] to=${to} subject="${subject}"\n${text}`);
    }
  }
}
