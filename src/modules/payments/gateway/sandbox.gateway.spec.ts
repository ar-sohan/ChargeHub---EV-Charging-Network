import { UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import type { CacheService } from '../../../redis/cache.service';
import {
  luhnValid,
  SANDBOX_CARDS,
  SandboxGateway,
  signPayload,
} from './sandbox.gateway';

const SECRET = 'test-secret-with-at-least-24-chars';

function gateway() {
  const config = new ConfigService({
    SANDBOX_WEBHOOK_SECRET: SECRET,
    FRONTEND_URL: 'http://web',
  });
  return new SandboxGateway({} as CacheService, config, {} as never);
}

describe('sandbox card rules', () => {
  it('validates card numbers with the Luhn check', () => {
    for (const card of Object.keys(SANDBOX_CARDS))
      expect(luhnValid(card)).toBe(true);
    expect(luhnValid('4242424242424241')).toBe(false);
    expect(luhnValid('1234')).toBe(false);
  });
});

describe('sandbox webhook signatures', () => {
  const body = JSON.stringify({
    id: 'evt_1',
    type: 'payment.failed',
    data: { sessionId: 's', reason: 'x' },
  });

  it('accepts a correctly signed, fresh payload', () => {
    const event = gateway().parseWebhook(
      Buffer.from(body),
      signPayload(SECRET, body),
    );
    expect(event.id).toBe('evt_1');
  });

  it('rejects a tampered body', () => {
    const sig = signPayload(SECRET, body);
    const tampered = body.replace('evt_1', 'evt_2');
    expect(() => gateway().parseWebhook(Buffer.from(tampered), sig)).toThrow(
      UnauthorizedException,
    );
  });

  it('rejects a signature made with another secret', () => {
    expect(() =>
      gateway().parseWebhook(
        Buffer.from(body),
        signPayload('another-secret-of-24-characters', body),
      ),
    ).toThrow('Invalid signature');
  });

  it('rejects replayed payloads outside the tolerance window', () => {
    const old = Math.floor(Date.now() / 1000) - 3600;
    expect(() =>
      gateway().parseWebhook(Buffer.from(body), signPayload(SECRET, body, old)),
    ).toThrow('tolerance');
  });

  it('rejects missing signatures', () => {
    expect(() => gateway().parseWebhook(Buffer.from(body), undefined)).toThrow(
      'Missing signature',
    );
  });
});
