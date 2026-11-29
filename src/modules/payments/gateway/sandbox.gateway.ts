import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import {
  BadRequestException,
  forwardRef,
  GoneException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Job, Queue } from 'bullmq';

import { CacheService } from '../../../redis/cache.service';
import { PaymentsService } from '../payments.service';
import type { GatewayEvent, PaymentGateway } from './payment-gateway';

export const SANDBOX_QUEUE = 'sandbox-gateway';
const SESSION_TTL_SECONDS = 30 * 60;
const SIGNATURE_TOLERANCE_SECONDS = 300;

interface SandboxSession {
  id: string;
  paymentId: string;
  reference: string;
  amount: number;
  currency: string;
  description: string;
  customerEmail: string;
  returnUrl: string;
  status: 'open' | 'succeeded' | 'failed';
  expiresAt: string;
}

/**
 * Test cards, mirroring how real gateways publish theirs.
 * Anything else that passes the Luhn check succeeds.
 */
export const SANDBOX_CARDS: Record<
  string,
  { outcome: 'succeeded' | 'failed'; reason?: string }
> = {
  '4242424242424242': { outcome: 'succeeded' },
  '5555555555554444': { outcome: 'succeeded' },
  '4000000000000002': { outcome: 'failed', reason: 'Card declined' },
  '4000000000009995': { outcome: 'failed', reason: 'Insufficient funds' },
  '4000000000000069': { outcome: 'failed', reason: 'Card expired' },
};

export function luhnValid(number: string) {
  let sum = 0;
  for (let i = 0; i < number.length; i++) {
    let d = Number(number[number.length - 1 - i]);
    if (i % 2 === 1) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return number.length >= 12 && sum % 10 === 0;
}

export function signPayload(
  secret: string,
  body: string,
  timestamp = Math.floor(Date.now() / 1000),
) {
  const v1 = createHmac('sha256', secret)
    .update(`${timestamp}.${body}`)
    .digest('hex');
  return `t=${timestamp},v1=${v1}`;
}

const id = (prefix: string) =>
  `${prefix}_${randomBytes(12).toString('base64url')}`;

/**
 * A self-contained imitation of a hosted-checkout card gateway:
 * sessions, a hosted payment page (rendered by the web app at /pay/sandbox/:id),
 * test cards, asynchronous HMAC-signed webhooks with retries, and refunds.
 * Nothing leaves the server and no real money moves.
 */
@Injectable()
export class SandboxGateway implements PaymentGateway {
  readonly name = 'sandbox';
  private readonly logger = new Logger(SandboxGateway.name);

  constructor(
    private readonly cache: CacheService,
    private readonly config: ConfigService,
    @InjectQueue(SANDBOX_QUEUE) private readonly queue: Queue,
  ) {}

  private get secret() {
    return this.config.getOrThrow<string>('SANDBOX_WEBHOOK_SECRET');
  }

  async createCheckout(input: Parameters<PaymentGateway['createCheckout']>[0]) {
    const sessionId = id('cs_sbx');
    const expiresAt = new Date(Date.now() + SESSION_TTL_SECONDS * 1000);
    const session: SandboxSession = {
      id: sessionId,
      ...input,
      status: 'open',
      expiresAt: expiresAt.toISOString(),
    };
    await this.cache.set(
      `sbx:session:${sessionId}`,
      session,
      SESSION_TTL_SECONDS,
    );
    const base = this.config.getOrThrow<string>('FRONTEND_URL');
    return {
      sessionId,
      checkoutUrl: `${base}/pay/sandbox/${sessionId}`,
      expiresAt,
    };
  }

  /** Public view for the hosted page; never exposes internal ids. */
  async getSession(sessionId: string) {
    const s = await this.cache.get<SandboxSession>(`sbx:session:${sessionId}`);
    if (!s) throw new NotFoundException('This checkout session has expired');
    return {
      id: s.id,
      merchant: 'ChargeHub',
      reference: s.reference,
      description: s.description,
      amount: s.amount,
      currency: s.currency,
      customerEmail: s.customerEmail,
      status: s.status,
      expiresAt: s.expiresAt,
      returnUrl: s.returnUrl,
      testCards: Object.entries(SANDBOX_CARDS).map(([number, v]) => ({
        number,
        outcome: v.reason ?? 'Success',
      })),
    };
  }

  /** The hosted page's "Pay" button. Outcome is decided by the test card. */
  async pay(
    sessionId: string,
    card: { number: string; expMonth: number; expYear: number; cvc: string },
  ) {
    const key = `sbx:session:${sessionId}`;
    const s = await this.cache.get<SandboxSession>(key);
    if (!s) throw new NotFoundException('This checkout session has expired');
    if (s.status !== 'open')
      throw new GoneException('This checkout session is already completed');

    const number = card.number.replace(/\s+/g, '');
    if (!/^\d{12,19}$/.test(number) || !luhnValid(number)) {
      throw new BadRequestException('Card number is not valid');
    }
    const now = new Date();
    const expiry = new Date(
      card.expYear < 100 ? 2000 + card.expYear : card.expYear,
      card.expMonth,
      1,
    );
    if (card.expMonth < 1 || card.expMonth > 12 || expiry <= now) {
      throw new BadRequestException('Card has expired');
    }
    if (!/^\d{3,4}$/.test(card.cvc))
      throw new BadRequestException('Security code is not valid');

    const rule = SANDBOX_CARDS[number] ?? { outcome: 'succeeded' as const };
    s.status = rule.outcome;
    await this.cache.set(key, s, SESSION_TTL_SECONDS);

    const brand = number.startsWith('4')
      ? 'VISA'
      : number.startsWith('5')
        ? 'MASTERCARD'
        : 'CARD';
    const event: GatewayEvent =
      rule.outcome === 'succeeded'
        ? {
            id: id('evt'),
            type: 'payment.succeeded',
            data: {
              sessionId,
              txnId: id('txn_sbx'),
              amount: s.amount,
              instrument: `${brand} •••• ${number.slice(-4)}`,
            },
          }
        : {
            id: id('evt'),
            type: 'payment.failed',
            data: { sessionId, reason: rule.reason! },
          };

    // Like a real gateway, the result reaches us by webhook, not by this response.
    await this.queue.add('deliver-webhook', event, { jobId: event.id });
    return {
      status: rule.outcome,
      message: rule.reason ?? 'Payment approved',
      returnUrl: s.returnUrl,
    };
  }

  async refund(input: {
    gatewayTxnId: string;
    amount: number;
    reason: string;
  }) {
    this.logger.log(
      `sandbox refund ${input.amount} on ${input.gatewayTxnId}: ${input.reason}`,
    );
    return { refundId: id('re_sbx') };
  }

  parseWebhook(rawBody: Buffer, header: string | undefined): GatewayEvent {
    const parts = Object.fromEntries(
      (header ?? '').split(',').map((kv) => kv.split('=') as [string, string]),
    );
    const t = Number(parts.t);
    if (!t || !parts.v1) throw new UnauthorizedException('Missing signature');
    if (Math.abs(Date.now() / 1000 - t) > SIGNATURE_TOLERANCE_SECONDS) {
      throw new UnauthorizedException('Signature timestamp outside tolerance');
    }
    const expected = createHmac('sha256', this.secret)
      .update(`${t}.${rawBody.toString('utf8')}`)
      .digest();
    const given = Buffer.from(parts.v1, 'hex');
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
      throw new UnauthorizedException('Invalid signature');
    }
    return JSON.parse(rawBody.toString('utf8')) as GatewayEvent;
  }

  sign(body: string) {
    return signPayload(this.secret, body);
  }
}

/**
 * Delivers sandbox webhooks. With API_PUBLIC_URL set it POSTs to the real
 * webhook endpoint over HTTP (exactly like an external gateway); otherwise it
 * hands the signed payload to the same handler in-process. Failed deliveries
 * retry with exponential backoff.
 */
@Processor(SANDBOX_QUEUE)
export class SandboxWebhookDeliverer extends WorkerHost {
  constructor(
    private readonly gateway: SandboxGateway,
    private readonly config: ConfigService,
    @Inject(forwardRef(() => PaymentsService))
    private readonly payments: PaymentsService,
  ) {
    super();
  }

  async process(job: Job<GatewayEvent>) {
    const body = JSON.stringify(job.data);
    const signature = this.gateway.sign(body);
    const base = this.config.get<string>('API_PUBLIC_URL');
    if (!base) {
      await this.payments.handleGatewayWebhook(Buffer.from(body), signature);
      return;
    }
    const res = await fetch(`${base}/api/v1/payments/webhooks/sandbox`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-sandbox-signature': signature,
      },
      body,
    });
    if (!res.ok) throw new Error(`webhook endpoint answered ${res.status}`);
  }
}
