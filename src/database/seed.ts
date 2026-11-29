/* eslint-disable no-console */
/**
 * Demo data for local development and reviews: npm run seed
 *
 * Creates one account per role (plus a few extras), eight approved garages
 * across Dhaka with parking and charging bays, one garage waiting for review,
 * and bookings/payments/tickets in every interesting state so each dashboard
 * has something to show. Idempotent: skips if the demo admin already exists
 * (use --reset to wipe and recreate). Refuses to run in production.
 */
import 'dotenv/config';
import * as bcrypt from 'bcrypt';
import { DataSource } from 'typeorm';

import { BookingStatus } from '../modules/bookings/booking.enums';
import { priceBooking } from '../modules/bookings/booking-rules';
import { Booking } from '../modules/bookings/entities/booking.entity';
import { Bay } from '../modules/garages/entities/bay.entity';
import { Garage } from '../modules/garages/entities/garage.entity';
import {
  ALWAYS_OPEN,
  Amenity,
  BayKind,
  ConnectorType,
  GarageStatus,
  OpeningHours,
} from '../modules/garages/garage.enums';
import {
  MaintenanceTicket,
  TicketEvent,
} from '../modules/maintenance/entities/ticket.entity';
import {
  TicketCategory,
  TicketEventKind,
  TicketSeverity,
  TicketStatus,
  TicketType,
} from '../modules/maintenance/maintenance.enums';
import { LedgerEntry } from '../modules/payments/entities/ledger-entry.entity';
import { Payment } from '../modules/payments/entities/payment.entity';
import {
  LedgerEntryType,
  PaymentMethod,
  PaymentStatus,
} from '../modules/payments/payment.enums';
import { OwnerProfile } from '../modules/users/entities/owner-profile.entity';
import {
  TechnicianProfile,
  TechnicianSkill,
} from '../modules/users/entities/technician-profile.entity';
import { User } from '../modules/users/entities/user.entity';
import {
  PayoutMethod,
  UserRole,
  UserStatus,
} from '../modules/users/user.enums';
import { buildDataSourceOptions } from './data-source-options';

const PASSWORD = process.env.SEED_PASSWORD ?? 'Password123';
const FEE = Number(process.env.PLATFORM_FEE_PERCENT ?? 10);

const dayHours = (
  open: string,
  close: string,
  fridayClosed = false,
): OpeningHours => ({
  mon: { open, close },
  tue: { open, close },
  wed: { open, close },
  thu: { open, close },
  fri: fridayClosed ? null : { open, close },
  sat: { open, close },
  sun: { open, close },
});

type BaySpec = [
  label: string,
  kind: BayKind,
  connector: ConnectorType | null,
  kw: number | null,
  price: number,
];
const charging = (
  label: string,
  connector: ConnectorType,
  kw: number,
  price: number,
): BaySpec => [label, BayKind.CHARGING, connector, kw, price];
const parking = (label: string, price: number): BaySpec => [
  label,
  BayKind.PARKING,
  null,
  null,
  price,
];

const GARAGES: Array<{
  owner: number;
  name: string;
  area: string;
  address: string;
  lat: number;
  lng: number;
  description: string;
  amenities: Amenity[];
  hours: OpeningHours;
  bays: BaySpec[];
  status?: GarageStatus;
}> = [
  {
    owner: 0,
    name: 'Gulshan Avenue Charge & Park',
    area: 'Gulshan',
    address: 'House 52, Gulshan Avenue, Gulshan 1',
    lat: 23.7806,
    lng: 90.4166,
    amenities: ['COVERED', 'CCTV', 'SECURITY_GUARD', 'WAITING_AREA', 'WIFI'],
    hours: ALWAYS_OPEN,
    description:
      'Basement level B2 under an office tower. Enter from the service lane behind the bank; tell the guard your booking reference.',
    bays: [
      charging('DC1', ConnectorType.CCS2, 60, 420),
      charging('DC2', ConnectorType.CCS2, 60, 420),
      charging('AC1', ConnectorType.TYPE2, 22, 220),
      charging('AC2', ConnectorType.TYPE2, 22, 220),
      parking('P1', 80),
      parking('P2', 80),
    ],
  },
  {
    owner: 0,
    name: 'Banani Road 11 Garage',
    area: 'Banani',
    address: 'Plot 7, Road 11, Block H, Banani',
    lat: 23.7937,
    lng: 90.4043,
    amenities: ['CCTV', 'CAFE_NEARBY', 'RESTROOM'],
    hours: dayHours('07:00', '23:00'),
    description:
      'Open-air courtyard with two wall chargers. Busy at lunch; book ahead on weekdays.',
    bays: [
      charging('A1', ConnectorType.TYPE2, 11, 160),
      charging('A2', ConnectorType.TYPE2, 11, 160),
      parking('B1', 70),
      parking('B2', 70),
      parking('B3', 70),
    ],
  },
  {
    owner: 1,
    name: 'Dhanmondi Lake View Parking',
    area: 'Dhanmondi',
    address: 'House 21, Road 8A, Dhanmondi',
    lat: 23.7465,
    lng: 90.3742,
    amenities: ['COVERED', 'CCTV', 'WHEELCHAIR_ACCESS'],
    hours: dayHours('06:00', '24:00'),
    description:
      'Ground floor of a residential building, two minutes from the lake. Height limit 2.1 m.',
    bays: [
      charging('E1', ConnectorType.CCS2, 30, 300),
      charging('E2', ConnectorType.CHADEMO, 30, 300),
      charging('E3', ConnectorType.SOCKET_3PIN, 3.3, 90),
      parking('P1', 60),
      parking('P2', 60),
    ],
  },
  {
    owner: 1,
    name: 'Uttara Sector 7 EV Hub',
    area: 'Uttara',
    address: 'Road 15, Sector 7, Uttara',
    lat: 23.8687,
    lng: 90.3984,
    amenities: ['SECURITY_GUARD', 'RESTROOM', 'WAITING_AREA', 'CAFE_NEARBY'],
    hours: ALWAYS_OPEN,
    description:
      'Dedicated EV lot near the airport road. Fast chargers for ride-share drivers, 24/7 attendant.',
    bays: [
      charging('F1', ConnectorType.CCS2, 120, 650),
      charging('F2', ConnectorType.CCS2, 120, 650),
      charging('F3', ConnectorType.GBT, 60, 400),
      charging('S1', ConnectorType.TYPE2, 22, 220),
      parking('P1', 50),
    ],
  },
  {
    owner: 2,
    name: 'Mirpur 10 Easy-Bike Point',
    area: 'Mirpur',
    address: 'Begum Rokeya Sarani, Mirpur 10',
    lat: 23.8069,
    lng: 90.3687,
    amenities: ['CCTV'],
    hours: dayHours('06:00', '23:00'),
    description:
      'Overnight and daytime charging for easy-bikes, e-rickshaws and e-motorcycles. Three-pin sockets, metered.',
    bays: [
      charging('R1', ConnectorType.SOCKET_3PIN, 3.3, 60),
      charging('R2', ConnectorType.SOCKET_3PIN, 3.3, 60),
      charging('R3', ConnectorType.SOCKET_3PIN, 3.3, 60),
      charging('R4', ConnectorType.SOCKET_3PIN, 3.3, 60),
    ],
  },
  {
    owner: 2,
    name: 'Bashundhara Block C Parking',
    area: 'Bashundhara',
    address: 'Road 5, Block C, Bashundhara R/A',
    lat: 23.8193,
    lng: 90.4316,
    amenities: ['COVERED', 'CCTV', 'SECURITY_GUARD'],
    hours: dayHours('08:00', '22:00', true),
    description: 'Covered parking near the university gate. Closed on Fridays.',
    bays: [
      charging('C1', ConnectorType.TYPE2, 7.4, 140),
      parking('P1', 60),
      parking('P2', 60),
      parking('P3', 60),
    ],
  },
  {
    owner: 0,
    name: 'Mohakhali DOHS Garage',
    area: 'Mohakhali',
    address: 'Road 30, Mohakhali DOHS',
    lat: 23.7808,
    lng: 90.3948,
    amenities: ['CCTV', 'SECURITY_GUARD', 'WIFI'],
    hours: dayHours('07:00', '22:00'),
    description:
      'Quiet residential garage with a single fast charger; good for a top-up during meetings.',
    bays: [
      charging('Q1', ConnectorType.CCS2, 50, 380),
      parking('P1', 70),
      parking('P2', 70),
    ],
  },
  {
    owner: 1,
    name: 'Motijheel Commercial Car Park',
    area: 'Motijheel',
    address: '9 Dilkusha C/A, Motijheel',
    lat: 23.733,
    lng: 90.4172,
    amenities: ['COVERED', 'SECURITY_GUARD', 'RESTROOM'],
    hours: dayHours('08:00', '21:00', true),
    description:
      'Multi-storey car park in the business district. Level 3 has the charging bays.',
    bays: [
      charging('L3-1', ConnectorType.TYPE2, 22, 230),
      charging('L3-2', ConnectorType.TYPE2, 22, 230),
      parking('L2-1', 90),
      parking('L2-2', 90),
      parking('L2-3', 90),
    ],
  },
  {
    owner: 2,
    name: 'Badda Link Road Garage',
    area: 'Badda',
    address: 'Pragati Sarani, Middle Badda',
    lat: 23.7804,
    lng: 90.4256,
    amenities: ['CCTV'],
    hours: dayHours('07:00', '23:00'),
    status: GarageStatus.PENDING_REVIEW,
    description: 'New listing waiting for admin review.',
    bays: [charging('N1', ConnectorType.CCS2, 40, 350), parking('P1', 60)],
  },
];

/** Aligned to 15 minutes, in UTC, offset from "now" by whole hours. */
function slot(hoursFromNow: number, durationHours: number) {
  const start = new Date();
  start.setUTCMinutes(0, 0, 0);
  start.setUTCHours(start.getUTCHours() + hoursFromNow);
  return {
    startsAt: start,
    endsAt: new Date(start.getTime() + durationHours * 3_600_000),
  };
}

let refCounter = 0;
const ref = (prefix: string) =>
  `${prefix}-${(Date.now().toString(36).slice(-3) + (refCounter++).toString(36)).toUpperCase().padStart(6, 'X')}`;

async function main() {
  if (
    process.env.NODE_ENV === 'production' &&
    process.env.SEED_ALLOW_PRODUCTION !== 'true'
  ) {
    throw new Error(
      'Refusing to seed a production database (set SEED_ALLOW_PRODUCTION=true to override)',
    );
  }
  const db = await new DataSource({
    ...buildDataSourceOptions(process.env),
    migrationsRun: true,
  }).initialize();
  await db.runMigrations();

  const adminEmail = (
    process.env.SEED_ADMIN_EMAIL ?? 'admin@chargehub.dev'
  ).toLowerCase();
  if (process.argv.includes('--reset')) {
    console.log('Resetting all application data...');
    await db.query(`TRUNCATE audit_logs, maintenance_ticket_events, maintenance_tickets, ledger_entries, payouts,
      payments, bookings, bays, garages, notifications, refresh_tokens, technician_profiles, owner_profiles, users CASCADE`);
  } else if (
    await db.getRepository(User).exists({ where: { email: adminEmail } })
  ) {
    console.log(
      `Seed data already present (${adminEmail}). Run with --reset to recreate.`,
    );
    await db.destroy();
    return;
  }

  const hash = await bcrypt.hash(PASSWORD, 12);
  const users = db.getRepository(User);
  const mk = (
    fullName: string,
    email: string,
    role: UserRole,
    phone: string,
    status = UserStatus.ACTIVE,
  ) =>
    users.save(
      users.create({
        fullName,
        email,
        role,
        phone,
        status,
        passwordHash: hash,
      }),
    );

  await db.transaction(async (m) => {
    const admin = await mk(
      'Farhana Akter',
      adminEmail,
      UserRole.ADMIN,
      '01700000001',
    );
    const owners = [
      await mk(
        'Tanvir Rahman',
        'owner@chargehub.dev',
        UserRole.GARAGE_OWNER,
        '01711000001',
      ),
      await mk(
        'Sadia Islam',
        'owner2@chargehub.dev',
        UserRole.GARAGE_OWNER,
        '01711000002',
      ),
      await mk(
        'Kamal Hossain',
        'owner3@chargehub.dev',
        UserRole.GARAGE_OWNER,
        '01711000003',
      ),
    ];
    await m.save(OwnerProfile, [
      {
        userId: owners[0].id,
        businessName: 'Rahman Parking Ltd.',
        payoutMethod: PayoutMethod.BKASH,
        payoutAccount: '01711000001',
      },
      {
        userId: owners[1].id,
        businessName: 'Lakeside Properties',
        payoutMethod: PayoutMethod.BANK,
        payoutAccount: 'DBBL 1051100023456',
      },
      {
        userId: owners[2].id,
        businessName: null,
        payoutMethod: PayoutMethod.NAGAD,
        payoutAccount: '01711000003',
      },
    ]);
    const drivers = [
      await mk(
        'Nusrat Jahan',
        'driver@chargehub.dev',
        UserRole.DRIVER,
        '01811000001',
      ),
      await mk(
        'Arif Chowdhury',
        'driver2@chargehub.dev',
        UserRole.DRIVER,
        '01811000002',
      ),
    ];
    const tech = await mk(
      'Mahmudul Hasan',
      'tech@chargehub.dev',
      UserRole.TECHNICIAN,
      '01911000001',
    );
    const pendingTech = await mk(
      'Rubel Mia',
      'tech2@chargehub.dev',
      UserRole.TECHNICIAN,
      '01911000002',
      UserStatus.PENDING_APPROVAL,
    );
    await m.save(TechnicianProfile, [
      {
        userId: tech.id,
        skills: [
          'DC_FAST_CHARGERS',
          'AC_CHARGERS',
          'ELECTRICAL',
        ] as TechnicianSkill[],
        experienceYears: 7,
        certification: 'BETS EVSE Installer L2',
        serviceArea: 'Dhaka North',
        approvedAt: new Date(),
        approvedById: admin.id,
      },
      {
        userId: pendingTech.id,
        skills: ['ELECTRICAL', 'CIVIL'] as TechnicianSkill[],
        experienceYears: 3,
        certification: null,
        serviceArea: 'Mirpur',
      },
    ]);

    const garages: Garage[] = [];
    const baysByGarage = new Map<string, Bay[]>();
    for (const g of GARAGES) {
      const garage = await m.save(
        m.create(Garage, {
          ownerId: owners[g.owner].id,
          name: g.name,
          description: g.description,
          addressLine: g.address,
          area: g.area,
          city: 'Dhaka',
          latitude: g.lat,
          longitude: g.lng,
          contactPhone: owners[g.owner].phone,
          amenities: g.amenities,
          openingHours: g.hours,
          photos: [],
          status: g.status ?? GarageStatus.ACTIVE,
          reviewedAt: g.status ? null : new Date(),
          reviewedById: g.status ? null : admin.id,
        }),
      );
      const bays = await m.save(
        g.bays.map(([label, kind, connector, powerKw, pricePerHour]) =>
          m.create(Bay, {
            garageId: garage.id,
            label,
            kind,
            connector,
            powerKw,
            pricePerHour,
          }),
        ),
      );
      garages.push(garage);
      baysByGarage.set(garage.id, bays);
    }

    const book = async (
      driver: User,
      garageIdx: number,
      bayIdx: number,
      window: { startsAt: Date; endsAt: Date },
      status: BookingStatus,
      payment?: {
        method: PaymentMethod;
        status: PaymentStatus;
        verified?: boolean;
        txn?: string;
      },
      extra: Partial<Booking> = {},
    ) => {
      const garage = garages[garageIdx];
      const bay = baysByGarage.get(garage.id)![bayIdx];
      const price = priceBooking(
        bay.pricePerHour,
        window.startsAt,
        window.endsAt,
        FEE,
      );
      const booking = await m.save(
        m.create(Booking, {
          reference: ref('CH'),
          driverId: driver.id,
          bayId: bay.id,
          garageId: garage.id,
          ...window,
          status,
          holdExpiresAt:
            status === BookingStatus.PENDING_PAYMENT
              ? new Date(Date.now() + 15 * 60_000)
              : null,
          vehiclePlate:
            driver === drivers[0]
              ? 'DHAKA METRO GA 11-2345'
              : 'DHAKA METRO KHA 52-0911',
          vehicleModel:
            driver === drivers[0] ? 'BYD Atto 3' : 'Hyundai Kona Electric',
          ...price,
          ...extra,
        }),
      );
      if (payment) {
        await m.save(
          m.create(Payment, {
            reference: ref('PAY'),
            bookingId: booking.id,
            driverId: driver.id,
            amount: booking.amount,
            method: payment.method,
            status: payment.status,
            instrument:
              payment.method === PaymentMethod.CARD ? 'VISA •••• 4242' : null,
            gatewayTxnId:
              payment.method === PaymentMethod.CARD
                ? `txn_sbx_seed${refCounter}`
                : null,
            walletTxnId: payment.txn ?? null,
            payerAccount:
              payment.method === PaymentMethod.CARD ? null : driver.phone,
            verifiedAt: payment.verified ? new Date() : null,
            verifiedById: payment.verified ? admin.id : null,
          }),
        );
      }
      return booking;
    };

    const [nusrat, arif] = drivers;
    // History: completed, verified, settled into the owner's ledger.
    for (const [i, days] of [
      [0, 9],
      [1, 6],
      [3, 4],
      [6, 2],
    ] as const) {
      const w = slot(-24 * days, 2);
      const b = await book(
        nusrat,
        i,
        0,
        w,
        BookingStatus.COMPLETED,
        {
          method: PaymentMethod.CARD,
          status: PaymentStatus.VERIFIED,
          verified: true,
        },
        { checkedInAt: w.startsAt, checkedOutAt: w.endsAt, energyKwh: 24.5 },
      );
      await m.insert(LedgerEntry, {
        ownerId: garages[i].ownerId,
        type: LedgerEntryType.EARNING,
        amount: b.ownerEarning,
        bookingId: b.id,
        description: `Booking ${b.reference}`,
      });
    }
    await book(
      arif,
      2,
      0,
      slot(-24 * 3, 1),
      BookingStatus.COMPLETED,
      {
        method: PaymentMethod.BKASH,
        status: PaymentStatus.CAPTURED,
        txn: 'SEED7KD2Q91',
      },
      {},
    );
    // Upcoming and live.
    await book(nusrat, 0, 2, slot(20, 2), BookingStatus.CONFIRMED, {
      method: PaymentMethod.CARD,
      status: PaymentStatus.CAPTURED,
    });
    await book(arif, 3, 0, slot(26, 1), BookingStatus.CONFIRMED, {
      method: PaymentMethod.CARD,
      status: PaymentStatus.VERIFIED,
      verified: true,
    });
    // Admin queue: manual payments to check.
    await book(arif, 1, 0, slot(30, 2), BookingStatus.PAYMENT_REVIEW, {
      method: PaymentMethod.BKASH,
      status: PaymentStatus.AWAITING_VERIFICATION,
      txn: 'BKX8M2Q7PL',
    });
    await book(nusrat, 6, 0, slot(48, 1), BookingStatus.PAYMENT_REVIEW, {
      method: PaymentMethod.NAGAD,
      status: PaymentStatus.AWAITING_VERIFICATION,
      txn: 'NG73KD91QX',
    });
    // Cancelled one, for history.
    await book(
      arif,
      0,
      0,
      slot(-24 * 5, 1),
      BookingStatus.CANCELLED,
      undefined,
      { cancelledAt: new Date(), cancellationReason: 'Plans changed' },
    );

    // Maintenance: one open on the board, one being worked on.
    const mirpur = garages[4];
    const mirpurBays = baysByGarage.get(mirpur.id)!;
    await m.update(Bay, mirpurBays[3].id, {
      status: 'OUT_OF_SERVICE' as Bay['status'],
    });
    const t1 = await m.save(
      m.create(MaintenanceTicket, {
        reference: ref('MT'),
        garageId: mirpur.id,
        bayId: mirpurBays[3].id,
        type: TicketType.FAULT,
        category: TicketCategory.ELECTRICAL,
        severity: TicketSeverity.HIGH,
        title: 'Socket R4 sparks when plugged in',
        description:
          'Visible sparking at the socket face when an easy-bike charger is connected. Breaker has not tripped.',
        reportedById: owners[2].id,
        reporterRole: UserRole.GARAGE_OWNER,
        takesBayOffline: true,
      }),
    );
    const gulshanBays = baysByGarage.get(garages[0].id)!;
    const t2 = await m.save(
      m.create(MaintenanceTicket, {
        reference: ref('MT'),
        garageId: garages[0].id,
        bayId: gulshanBays[1].id,
        type: TicketType.FAULT,
        category: TicketCategory.CHARGER,
        severity: TicketSeverity.MEDIUM,
        title: 'DC2 drops to 20 kW after ten minutes',
        description:
          'Charging starts at full power and falls to about 20 kW. Cooling fan sounds louder than DC1.',
        reportedById: drivers[0].id,
        reporterRole: UserRole.DRIVER,
        status: TicketStatus.IN_PROGRESS,
        technicianId: tech.id,
        assignedAt: new Date(Date.now() - 3 * 3_600_000),
        startedAt: new Date(Date.now() - 2 * 3_600_000),
      }),
    );
    const t3 = await m.save(
      m.create(MaintenanceTicket, {
        reference: ref('MT'),
        garageId: garages[1].id,
        bayId: null,
        type: TicketType.UPGRADE,
        category: TicketCategory.CHARGER,
        severity: TicketSeverity.LOW,
        title: 'Replace A1/A2 with 22 kW wallboxes',
        description:
          'Drivers ask for faster AC. Please quote and install two 22 kW Type 2 wallboxes on the existing circuit if capacity allows.',
        reportedById: owners[0].id,
        reporterRole: UserRole.GARAGE_OWNER,
      }),
    );
    await m.insert(TicketEvent, [
      {
        ticketId: t1.id,
        actorId: owners[2].id,
        kind: TicketEventKind.CREATED,
        toStatus: TicketStatus.OPEN,
        note: t1.description,
      },
      {
        ticketId: t1.id,
        actorId: null,
        kind: TicketEventKind.BAY_OFFLINE,
        note: 'Bay R4 taken offline',
      },
      {
        ticketId: t2.id,
        actorId: drivers[0].id,
        kind: TicketEventKind.CREATED,
        toStatus: TicketStatus.OPEN,
        note: t2.description,
      },
      {
        ticketId: t2.id,
        actorId: admin.id,
        kind: TicketEventKind.ASSIGNED,
        note: `Assigned to ${tech.fullName}`,
      },
      {
        ticketId: t2.id,
        actorId: tech.id,
        kind: TicketEventKind.STATUS,
        toStatus: TicketStatus.IN_PROGRESS,
        note: 'On site, checking the power module temperatures',
      },
      {
        ticketId: t3.id,
        actorId: owners[0].id,
        kind: TicketEventKind.CREATED,
        toStatus: TicketStatus.OPEN,
        note: t3.description,
      },
    ]);
  });

  console.log(`
Seeded ChargeHub demo data. Every account uses the password: ${PASSWORD}

  Admin         ${adminEmail}
  Garage owner  owner@chargehub.dev   (also owner2@, owner3@)
  Driver        driver@chargehub.dev  (also driver2@)
  Technician    tech@chargehub.dev    (tech2@ is waiting for approval)
`);
  await db.destroy();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
