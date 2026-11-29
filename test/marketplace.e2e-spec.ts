import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import TestAgent from 'supertest/lib/agent';

import {
  bootApp,
  currentSlot,
  eventually,
  makeAdmin,
  signUp,
  window,
} from './utils';

/**
 * The whole concept, end to end, through HTTP only:
 * owner lists a garage -> admin approves -> driver finds and books it ->
 * pays (card sandbox and bKash) -> admin validates -> session -> owner earns ->
 * a fault takes a bay offline -> technician fixes it.
 */
describe('Marketplace (e2e)', () => {
  let app: INestApplication<App>;
  let admin: TestAgent;
  let owner: TestAgent;
  let driver: TestAgent;
  let driver2: TestAgent;
  let tech: TestAgent;
  let garageId: string;
  const bays: Record<string, string> = {};

  beforeAll(async () => {
    app = await bootApp();
    admin = await makeAdmin(app);
    owner = await signUp(app, {
      fullName: 'Owner One',
      email: 'owner@e2e.test',
      role: 'GARAGE_OWNER',
      owner: { payoutMethod: 'BKASH', payoutAccount: '01711111111' },
    });
    driver = await signUp(app, {
      fullName: 'Driver One',
      email: 'driver@e2e.test',
      role: 'DRIVER',
    });
    driver2 = await signUp(app, {
      fullName: 'Driver Two',
      email: 'driver2@e2e.test',
      role: 'DRIVER',
    });
    tech = await signUp(app, {
      fullName: 'Tech One',
      email: 'tech@e2e.test',
      role: 'TECHNICIAN',
      technician: { skills: ['DC_FAST_CHARGERS'], experienceYears: 5 },
    });
  });

  afterAll(() => app.close());

  describe('listing a garage', () => {
    it('owner creates a draft and cannot submit it without bays', async () => {
      const res = await owner
        .post('/api/v1/owner/garages')
        .send({
          name: 'E2E Garage',
          addressLine: 'Road 1, Gulshan 1',
          area: 'Gulshan',
          latitude: 23.7806,
          longitude: 90.4166,
        })
        .expect(201);
      garageId = res.body.id;
      expect(res.body.status).toBe('DRAFT');
      await owner.post(`/api/v1/owner/garages/${garageId}/submit`).expect(400);
    });

    it('owner adds bays and submits for review', async () => {
      for (const [label, body] of Object.entries({
        DC1: {
          kind: 'CHARGING',
          connector: 'CCS2',
          powerKw: 60,
          pricePerHour: 400,
        },
        DC2: {
          kind: 'CHARGING',
          connector: 'CCS2',
          powerKw: 60,
          pricePerHour: 400,
        },
        P1: { kind: 'PARKING', pricePerHour: 80 },
      })) {
        const res = await owner
          .post(`/api/v1/owner/garages/${garageId}/bays`)
          .send({ label, ...body })
          .expect(201);
        bays[label] = res.body.id;
      }
      const res = await owner
        .post(`/api/v1/owner/garages/${garageId}/submit`)
        .expect(200);
      expect(res.body.status).toBe('PENDING_REVIEW');
    });

    it('drivers cannot see it until an admin approves', async () => {
      await request(app.getHttpServer())
        .get(`/api/v1/garages/${garageId}`)
        .expect(404);
      await driver
        .post(`/api/v1/admin/garages/${garageId}/approve`)
        .send({})
        .expect(403);
      const res = await admin
        .post(`/api/v1/admin/garages/${garageId}/approve`)
        .send({})
        .expect(200);
      expect(res.body.status).toBe('ACTIVE');
    });

    it('shows up in a nearby search with bay aggregates', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/v1/garages')
        .query({ lat: 23.7808, lng: 90.4093, radiusKm: 5, connector: 'CCS2' })
        .expect(200);
      expect(res.body.total).toBe(1);
      expect(res.body.items[0]).toMatchObject({
        id: garageId,
        chargingBays: 2,
        maxPowerKw: 60,
      });
      expect(res.body.items[0].distanceKm).toBeLessThan(1);
    });
  });

  describe('booking and paying', () => {
    let bookingId: string;

    it('quotes a window and lets exactly one of many concurrent drivers book it', async () => {
      const w = window(30, 2);
      const quote = await request(app.getHttpServer())
        .get('/api/v1/bookings/quote')
        .query({ bayId: bays.DC1, ...w })
        .expect(200);
      expect(quote.body).toMatchObject({
        available: true,
        amount: 800,
        platformFee: 80,
        ownerEarning: 720,
      });

      const racers = await Promise.all(
        Array.from({ length: 6 }, async (_, i) =>
          signUp(app, {
            fullName: `Racer ${i}`,
            email: `racer${i}@e2e.test`,
            role: 'DRIVER',
          }),
        ),
      );
      const results = await Promise.all(
        racers.map((r) =>
          r.post('/api/v1/bookings').send({ bayId: bays.DC1, ...w }),
        ),
      );
      expect(results.filter((r) => r.status === 201)).toHaveLength(1);
      expect(results.filter((r) => r.status === 409)).toHaveLength(5);
    });

    it('owners cannot book their own bays', async () => {
      await owner
        .post('/api/v1/bookings')
        .send({ bayId: bays.DC2, ...window(40) })
        .expect(403);
    });

    it('a declined card leaves the bay held; a good card confirms it via the signed webhook', async () => {
      const res = await driver
        .post('/api/v1/bookings')
        .send({ bayId: bays.DC2, ...window(30, 2) })
        .expect(201);
      bookingId = res.body.id;
      expect(res.body.status).toBe('PENDING_PAYMENT');

      const pay = async (number: string) => {
        const checkout = await driver
          .post('/api/v1/payments/checkout')
          .send({ bookingId })
          .expect(201);
        const sessionId = checkout.body.checkoutUrl.split('/').pop();
        return request(app.getHttpServer())
          .post(`/api/v1/payments/sandbox/sessions/${sessionId}/pay`)
          .send({ number, expMonth: 12, expYear: 2035, cvc: '123' })
          .expect(200);
      };

      expect((await pay('4000000000000002')).body.status).toBe('failed');
      await eventually(
        () =>
          driver.get('/api/v1/payments').then((r) => r.body.items[0]?.status),
        (s) => s === 'FAILED',
      );
      expect(
        (await driver.get(`/api/v1/bookings/${bookingId}`)).body.status,
      ).toBe('PENDING_PAYMENT');

      expect((await pay('4242424242424242')).body.status).toBe('succeeded');
      await eventually(
        () =>
          driver
            .get(`/api/v1/bookings/${bookingId}`)
            .then((r) => r.body.status),
        (s) => s === 'CONFIRMED',
      );
    });

    it('other drivers cannot see the booking', async () => {
      await driver2.get(`/api/v1/bookings/${bookingId}`).expect(404);
    });

    it('rejects forged gateway webhooks', async () => {
      await request(app.getHttpServer())
        .post('/api/v1/payments/webhooks/sandbox')
        .set(
          'x-sandbox-signature',
          `t=${Math.floor(Date.now() / 1000)},v1=deadbeef`,
        )
        .send({
          id: 'evt_forged',
          type: 'payment.succeeded',
          data: { sessionId: 'x' },
        })
        .expect(401);
    });

    it('bKash: admin validates the TrxID; a TrxID cannot be reused', async () => {
      const b = await driver2
        .post('/api/v1/bookings')
        .send({ bayId: bays.P1, ...window(30, 1) })
        .expect(201);
      const p = await driver2
        .post('/api/v1/payments/manual')
        .send({
          bookingId: b.body.id,
          method: 'BKASH',
          walletTxnId: 'E2E7KD2Q91',
          payerAccount: '01811111111',
        })
        .expect(201);
      expect(
        (await driver2.get(`/api/v1/bookings/${b.body.id}`)).body.status,
      ).toBe('PAYMENT_REVIEW');

      const again = await driver2
        .post('/api/v1/bookings')
        .send({ bayId: bays.P1, ...window(33, 1) })
        .expect(201);
      await driver2
        .post('/api/v1/payments/manual')
        .send({
          bookingId: again.body.id,
          method: 'BKASH',
          walletTxnId: 'E2E7KD2Q91',
          payerAccount: '01811111111',
        })
        .expect(409);

      const queue = await admin
        .get('/api/v1/admin/payments')
        .query({ status: 'AWAITING_VERIFICATION' })
        .expect(200);
      expect(queue.body.items.map((i: { id: string }) => i.id)).toContain(
        p.body.id,
      );
      await admin
        .post(`/api/v1/admin/payments/${p.body.id}/verify`)
        .expect(200);
      expect(
        (await driver2.get(`/api/v1/bookings/${b.body.id}`)).body.status,
      ).toBe('CONFIRMED');

      const audit = await admin
        .get('/api/v1/admin/audit-logs')
        .query({ action: 'payment.verify' })
        .expect(200);
      expect(audit.body.items[0]).toMatchObject({
        entityType: 'payment',
        entityId: p.body.id,
      });
    });

    it('cancelling a confirmed card booking early refunds it in full', async () => {
      const res = await driver
        .post(`/api/v1/bookings/${bookingId}/cancel`)
        .send({})
        .expect(200);
      expect(res.body.status).toBe('CANCELLED');
      await eventually(
        () =>
          driver
            .get('/api/v1/payments')
            .then((r) =>
              r.body.items.find(
                (p: { status: string }) => p.status === 'REFUNDED',
              ),
            ),
        (p) => Boolean(p),
      );
    });
  });

  describe('a session settles into the owner ledger only after admin validation', () => {
    it('book now -> pay -> check in -> check out -> verify -> earnings', async () => {
      const b = await driver
        .post('/api/v1/bookings')
        .send({ bayId: bays.P1, ...currentSlot(45) })
        .expect(201);
      const checkout = await driver
        .post('/api/v1/payments/checkout')
        .send({ bookingId: b.body.id })
        .expect(201);
      await request(app.getHttpServer())
        .post(
          `/api/v1/payments/sandbox/sessions/${checkout.body.checkoutUrl.split('/').pop()}/pay`,
        )
        .send({
          number: '4242424242424242',
          expMonth: 12,
          expYear: 2035,
          cvc: '123',
        })
        .expect(200);
      await eventually(
        () =>
          driver
            .get(`/api/v1/bookings/${b.body.id}`)
            .then((r) => r.body.status),
        (s) => s === 'CONFIRMED',
      );
      await owner.post(`/api/v1/bookings/${b.body.id}/check-in`).expect(200);
      await owner
        .post(`/api/v1/bookings/${b.body.id}/check-out`)
        .send({ energyKwh: 4 })
        .expect(200);

      const before = await owner.get('/api/v1/owner/earnings').expect(200);
      expect(before.body.pendingSettlement).toBeGreaterThan(0);

      const captured = await admin
        .get('/api/v1/admin/payments')
        .query({ status: 'CAPTURED' })
        .expect(200);
      for (const p of captured.body.items)
        await admin.post(`/api/v1/admin/payments/${p.id}/verify`).expect(200);

      const after = await owner.get('/api/v1/owner/earnings').expect(200);
      expect(after.body.available).toBe(b.body.ownerEarning);
    });
  });

  describe('maintenance', () => {
    it('a critical fault moves bookings off the bay and a technician brings it back', async () => {
      const moving = await driver2
        .post('/api/v1/bookings')
        .send({ bayId: bays.DC2, ...window(50, 1) })
        .expect(201);
      const ticket = await owner
        .post('/api/v1/maintenance/tickets')
        .send({
          garageId,
          bayId: bays.DC2,
          type: 'FAULT',
          category: 'CHARGER',
          severity: 'CRITICAL',
          title: 'DC2 trips the breaker',
          description: 'RCD trips when a car is connected to DC2.',
        })
        .expect(201);

      const moved = await driver2
        .get(`/api/v1/bookings/${moving.body.id}`)
        .expect(200);
      expect(moved.body.bay.label).toBe('DC1');
      await driver
        .post('/api/v1/bookings')
        .send({ bayId: bays.DC2, ...window(60) })
        .expect(409);

      // Pending technicians can't work jobs until approved.
      await tech.get('/api/v1/maintenance/board').expect(403);
      const pending = await admin
        .get('/api/v1/admin/users')
        .query({ role: 'TECHNICIAN', status: 'PENDING_APPROVAL' });
      await admin
        .post(`/api/v1/admin/users/${pending.body.items[0].id}/approve`)
        .send({})
        .expect(200);

      const board = await tech.get('/api/v1/maintenance/board').expect(200);
      expect(board.body.items[0].id).toBe(ticket.body.id);
      await tech
        .post(`/api/v1/maintenance/tickets/${ticket.body.id}/claim`)
        .expect(200);
      await tech
        .post(`/api/v1/maintenance/tickets/${ticket.body.id}/start`)
        .expect(200);
      await tech
        .post(`/api/v1/maintenance/tickets/${ticket.body.id}/resolve`)
        .send({
          resolutionNote:
            'Replaced the faulty contactor and tested under load.',
          laborHours: 2,
        })
        .expect(200);

      const garage = await request(app.getHttpServer())
        .get(`/api/v1/garages/${garageId}`)
        .expect(200);
      expect(
        garage.body.bays.find((b: { label: string }) => b.label === 'DC2')
          .status,
      ).toBe('ACTIVE');

      const closed = await owner
        .post(`/api/v1/maintenance/tickets/${ticket.body.id}/close`)
        .send({})
        .expect(200);
      expect(closed.body.events.map((e: { kind: string }) => e.kind)).toEqual(
        expect.arrayContaining(['BAY_OFFLINE', 'BOOKING_MOVED', 'BAY_ONLINE']),
      );
    });
  });

  describe('accounts', () => {
    it('technicians created by an admin are active straight away', async () => {
      const res = await admin
        .post('/api/v1/admin/users')
        .send({
          fullName: 'Hired Tech',
          email: 'hired@e2e.test',
          password: 'Password123',
          role: 'TECHNICIAN',
          technician: { skills: ['ELECTRICAL'], experienceYears: 2 },
        })
        .expect(201);
      expect(res.body.status).toBe('ACTIVE');
    });

    it('a suspended user can still browse public pages anonymously', async () => {
      const suspended = await signUp(app, {
        fullName: 'Soon Gone',
        email: 'gone@e2e.test',
        role: 'DRIVER',
      });
      const me = await suspended.get('/api/v1/users/me').expect(200);
      await admin
        .post(`/api/v1/admin/users/${me.body.id}/suspend`)
        .send({ reason: 'Test' })
        .expect(200);
      await suspended.get('/api/v1/garages').expect(200);
    });

    it('suspension takes effect immediately, even for a live session', async () => {
      const me = await driver2.get('/api/v1/users/me').expect(200);
      await admin
        .post(`/api/v1/admin/users/${me.body.id}/suspend`)
        .send({ reason: 'Abuse' })
        .expect(200);
      await driver2.get('/api/v1/users/me').expect(403);
      await driver2.post('/api/v1/auth/refresh').expect(401);
    });
  });
});
