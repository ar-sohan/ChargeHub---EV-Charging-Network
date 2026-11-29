import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { Brackets, DataSource, In, Not, Repository } from 'typeorm';

import { paginate } from '../../common/dto/pagination.dto';
import { PG, pgCode } from '../../database/database-errors';
import { CacheService } from '../../redis/cache.service';
import { NotificationsService } from '../notifications/notifications.service';
import { UserRole } from '../users/user.enums';
import { normalisePhone } from '../users/users.service';
import {
  AdminGaragesQuery,
  CreateBayDto,
  CreateGarageDto,
  SearchGaragesQuery,
  UpdateBayDto,
  UpdateGarageDto,
} from './dto/garages.dto';
import { Bay } from './entities/bay.entity';
import { Garage } from './entities/garage.entity';
import {
  ALWAYS_OPEN,
  Amenity,
  BayKind,
  BayStatus,
  GarageStatus,
  OpeningHours,
} from './garage.enums';

/** Cache namespaces: listing data vs. anything that depends on bookings. */
export const CACHE_GARAGES = 'garages';
export const CACHE_AVAILABILITY = 'availability';

export interface GarageSearchHit {
  id: string;
  name: string;
  area: string;
  addressLine: string;
  city: string;
  latitude: number;
  longitude: number;
  photos: string[];
  amenities: string[];
  openingHours: OpeningHours;
  timezone: string;
  bayCount: number;
  chargingBays: number;
  minPrice: number | null;
  maxPowerKw: number | null;
  connectors: string[];
  distanceKm: number | null;
}

/**
 * Hook so the bookings module can narrow search to bays that are free in a
 * time window without the garages module depending on bookings.
 */
export interface BayAvailabilityFilter {
  sql(bayAlias: string, fromParam: string, toParam: string): string;
}

@Injectable()
export class GaragesService {
  private availabilityFilter?: BayAvailabilityFilter;

  constructor(
    @InjectRepository(Garage) private readonly garages: Repository<Garage>,
    @InjectRepository(Bay) private readonly bays: Repository<Bay>,
    @InjectDataSource() private readonly db: DataSource,
    private readonly cache: CacheService,
    private readonly notifications: NotificationsService,
  ) {}

  registerAvailabilityFilter(filter: BayAvailabilityFilter) {
    this.availabilityFilter = filter;
  }

  // ---------------------------------------------------------------- public

  async search(query: SearchGaragesQuery) {
    if (query.from && query.to && new Date(query.to) <= new Date(query.from)) {
      throw new BadRequestException('`to` must be after `from`');
    }
    const timed = Boolean(query.from && query.to);
    const key = JSON.stringify({
      ...query,
      // ~100 m grid so nearby searches share cache entries
      lat: query.lat?.toFixed(3),
      lng: query.lng?.toFixed(3),
    });
    return this.cache.getOrSet(
      timed ? CACHE_AVAILABILITY : CACHE_GARAGES,
      `search:${key}`,
      timed ? 15 : 120,
      () => this.runSearch(query),
    );
  }

  private async runSearch(q: SearchGaragesQuery) {
    const params: unknown[] = [];
    const p = (v: unknown) => {
      params.push(v);
      return `$${params.length}`;
    };

    const bayFilters = [`b.status = 'ACTIVE'`];
    if (q.kind) bayFilters.push(`b.kind = ${p(q.kind)}`);
    if (q.connector) bayFilters.push(`b.connector = ${p(q.connector)}`);
    if (q.minPowerKw) bayFilters.push(`b.power_kw >= ${p(q.minPowerKw)}`);
    if (q.from && q.to && this.availabilityFilter) {
      bayFilters.push(this.availabilityFilter.sql('b', p(q.from), p(q.to)));
    }

    const where = [`g.status = 'ACTIVE'`];
    let distance = 'NULL::float';
    if (q.lat !== undefined && q.lng !== undefined) {
      const lat = p(q.lat);
      const lng = p(q.lng);
      // Bounding box first (uses ix_garages_geo), exact great-circle distance after.
      const dLat = q.radiusKm / 111.32;
      const dLng =
        q.radiusKm /
        (111.32 * Math.max(Math.cos((q.lat * Math.PI) / 180), 0.01));
      where.push(
        `g.latitude BETWEEN ${p(q.lat - dLat)} AND ${p(q.lat + dLat)}`,
      );
      where.push(
        `g.longitude BETWEEN ${p(q.lng - dLng)} AND ${p(q.lng + dLng)}`,
      );
      distance = `(6371 * acos(least(1, cos(radians(${lat})) * cos(radians(g.latitude))
        * cos(radians(g.longitude) - radians(${lng})) + sin(radians(${lat})) * sin(radians(g.latitude)))))`;
    }
    if (q.q) {
      const term = p(`%${q.q.toLowerCase()}%`);
      where.push(
        `(lower(g.name) LIKE ${term} OR lower(g.area) LIKE ${term} OR lower(g.address_line) LIKE ${term})`,
      );
    }
    const having =
      distance !== 'NULL::float'
        ? `HAVING ${distance} <= ${p(q.radiusKm)}`
        : '';

    const rows: Array<Record<string, unknown>> = await this.db.query(
      `SELECT g.id, g.name, g.area, g.address_line, g.city, g.latitude, g.longitude, g.photos,
              g.amenities, g.opening_hours, g.timezone,
              count(b.id)::int AS bay_count,
              (count(b.id) FILTER (WHERE b.kind = 'CHARGING'))::int AS charging_bays,
              min(b.price_per_hour)::float AS min_price,
              max(b.power_kw)::float AS max_power_kw,
              coalesce(array_agg(DISTINCT b.connector::text) FILTER (WHERE b.connector IS NOT NULL), '{}') AS connectors,
              ${distance} AS distance_km,
              count(*) OVER () AS total
         FROM garages g
         JOIN bays b ON b.garage_id = g.id AND ${bayFilters.join(' AND ')}
        WHERE ${where.join(' AND ')}
        GROUP BY g.id
        ${having}
        ORDER BY distance_km ASC NULLS LAST, g.name ASC
        LIMIT ${p(q.pageSize)} OFFSET ${p(q.skip)}`,
      params,
    );

    const items: GarageSearchHit[] = rows.map((r) => ({
      id: r.id as string,
      name: r.name as string,
      area: r.area as string,
      addressLine: r.address_line as string,
      city: r.city as string,
      latitude: r.latitude as number,
      longitude: r.longitude as number,
      photos: r.photos as string[],
      amenities: r.amenities as string[],
      openingHours: r.opening_hours as OpeningHours,
      timezone: r.timezone as string,
      bayCount: r.bay_count as number,
      chargingBays: r.charging_bays as number,
      minPrice: r.min_price as number | null,
      maxPowerKw: r.max_power_kw as number | null,
      connectors: r.connectors as string[],
      distanceKm:
        r.distance_km === null
          ? null
          : Math.round(Number(r.distance_km) * 100) / 100,
    }));
    return paginate(items, Number(rows[0]?.total ?? 0), q);
  }

  async getPublic(id: string) {
    return this.cache.getOrSet(CACHE_GARAGES, `detail:${id}`, 120, async () => {
      const garage = await this.garages.findOne({
        where: { id, status: GarageStatus.ACTIVE },
        relations: { owner: true },
      });
      if (!garage) throw new NotFoundException('Garage not found');
      const bays = await this.bays.find({
        where: { garageId: id, status: Not(BayStatus.DISABLED) },
        order: { kind: 'ASC', label: 'ASC' },
      });
      const { owner, reviewNote: _note, reviewedById: _by, ...rest } = garage;
      return { ...rest, hostName: owner.fullName, bays };
    });
  }

  /** Used by bookings: an active bay in an active garage, with its garage. */
  async getBookableBay(bayId: string) {
    const bay = await this.bays.findOne({
      where: { id: bayId },
      relations: { garage: true },
    });
    if (!bay || bay.garage.status !== GarageStatus.ACTIVE) {
      throw new NotFoundException('Bay not found');
    }
    if (bay.status !== BayStatus.ACTIVE) {
      throw new ConflictException('This bay is not taking bookings right now');
    }
    return bay;
  }

  // ---------------------------------------------------------------- owner

  async listMine(ownerId: string) {
    const garages = await this.garages.find({
      where: { ownerId },
      relations: { bays: true },
      order: { createdAt: 'DESC' },
    });
    for (const g of garages)
      g.bays.sort((a, b) =>
        a.label.localeCompare(b.label, undefined, { numeric: true }),
      );
    return garages;
  }

  async getOwned(ownerId: string, id: string) {
    const garage = await this.garages.findOne({
      where: { id },
      relations: { bays: true },
    });
    if (!garage) throw new NotFoundException('Garage not found');
    if (garage.ownerId !== ownerId)
      throw new ForbiddenException('This garage belongs to someone else');
    garage.bays.sort((a, b) =>
      a.label.localeCompare(b.label, undefined, { numeric: true }),
    );
    return garage;
  }

  async create(ownerId: string, dto: CreateGarageDto) {
    const garage = await this.garages.save(
      this.garages.create({
        ...dto,
        ownerId,
        contactPhone: normalisePhone(dto.contactPhone),
        amenities: (dto.amenities ?? []) as Amenity[],
        openingHours: dto.openingHours ?? ALWAYS_OPEN,
        status: GarageStatus.DRAFT,
      }),
    );
    return this.getOwned(ownerId, garage.id);
  }

  async update(ownerId: string, id: string, dto: UpdateGarageDto) {
    const garage = await this.getOwned(ownerId, id);
    if (garage.status === GarageStatus.SUSPENDED) {
      throw new ForbiddenException(
        'Suspended garages cannot be edited. Contact support.',
      );
    }
    await this.garages.update(id, {
      ...dto,
      ...(dto.contactPhone !== undefined
        ? { contactPhone: normalisePhone(dto.contactPhone) }
        : {}),
      amenities: dto.amenities as Amenity[] | undefined,
      openingHours: dto.openingHours,
    });
    await this.invalidate();
    return this.getOwned(ownerId, id);
  }

  async submitForReview(ownerId: string, id: string) {
    const garage = await this.getOwned(ownerId, id);
    if (![GarageStatus.DRAFT, GarageStatus.REJECTED].includes(garage.status)) {
      throw new ConflictException(
        `A ${garage.status.toLowerCase()} garage cannot be submitted`,
      );
    }
    if (!garage.bays.some((b) => b.status === BayStatus.ACTIVE)) {
      throw new BadRequestException(
        'Add at least one active bay before submitting',
      );
    }
    await this.garages.update(id, {
      status: GarageStatus.PENDING_REVIEW,
      reviewNote: null,
    });
    await this.notifications.notifyRole(UserRole.ADMIN, {
      type: 'garage.submitted',
      title: 'Garage waiting for review',
      body: `${garage.name} (${garage.area}) was submitted with ${garage.bays.length} bay(s).`,
      data: { garageId: id },
    });
    return this.getOwned(ownerId, id);
  }

  async remove(ownerId: string, id: string) {
    const garage = await this.getOwned(ownerId, id);
    if (garage.status === GarageStatus.ACTIVE) {
      throw new ConflictException(
        'Unlist an active garage by contacting support, or disable its bays',
      );
    }
    await this.garages.delete(id); // FK on bookings blocks deletion once anyone has booked
    await this.invalidate();
  }

  async addBay(ownerId: string, garageId: string, dto: CreateBayDto) {
    await this.getOwned(ownerId, garageId);
    const bay = await this.bays.save(
      this.bays.create({ ...dto, garageId, ...this.chargerFields(dto) }),
    );
    await this.invalidate();
    return bay;
  }

  async updateBay(ownerId: string, bayId: string, dto: UpdateBayDto) {
    const bay = await this.ownedBay(ownerId, bayId);
    if (dto.status && bay.status === BayStatus.OUT_OF_SERVICE) {
      throw new ConflictException(
        'This bay has an open maintenance ticket; it reopens when resolved',
      );
    }
    const merged = { ...bay, ...dto };
    await this.bays.update(bayId, { ...dto, ...this.chargerFields(merged) });
    await this.invalidate();
    return this.bays.findOneByOrFail({ id: bayId });
  }

  async removeBay(ownerId: string, bayId: string) {
    await this.ownedBay(ownerId, bayId);
    try {
      await this.bays.delete(bayId);
    } catch (err) {
      // Booking history must stay intact, so a used bay can only be switched off.
      if (pgCode(err) === PG.FOREIGN_KEY_VIOLATION) {
        throw new ConflictException(
          'This bay has bookings on record. Switch it off instead of removing it.',
        );
      }
      throw err;
    }
    await this.invalidate();
  }

  async ownedBay(ownerId: string, bayId: string) {
    const bay = await this.bays.findOne({
      where: { id: bayId },
      relations: { garage: true },
    });
    if (!bay) throw new NotFoundException('Bay not found');
    if (bay.garage.ownerId !== ownerId)
      throw new ForbiddenException('This bay belongs to someone else');
    return bay;
  }

  /** Parking bays carry no charger data, whatever the client sent. */
  private chargerFields(
    dto: Partial<Pick<Bay, 'kind' | 'connector' | 'powerKw'>>,
  ) {
    return dto.kind === BayKind.PARKING
      ? { connector: null, powerKw: null }
      : {};
  }

  // ---------------------------------------------------------------- admin

  async adminList(query: AdminGaragesQuery) {
    const qb = this.garages
      .createQueryBuilder('g')
      .leftJoinAndSelect('g.owner', 'o')
      .loadRelationCountAndMap('g.bayCount', 'g.bays')
      .orderBy('g.updatedAt', 'DESC')
      .skip(query.skip)
      .take(query.pageSize);
    if (query.status)
      qb.andWhere('g.status = :status', { status: query.status });
    if (query.q) {
      const q = `%${query.q.toLowerCase()}%`;
      qb.andWhere(
        new Brackets((w) =>
          w
            .where('LOWER(g.name) LIKE :q', { q })
            .orWhere('LOWER(g.area) LIKE :q', { q }),
        ),
      );
    }
    const [items, total] = await qb.getManyAndCount();
    return paginate(items, total, query);
  }

  async adminGet(id: string) {
    const garage = await this.garages.findOne({
      where: { id },
      relations: { bays: true, owner: true },
    });
    if (!garage) throw new NotFoundException('Garage not found');
    return garage;
  }

  async review(
    id: string,
    adminId: string,
    decision: 'approve' | 'reject' | 'suspend',
    note?: string,
  ) {
    const garage = await this.adminGet(id);
    const allowed: Record<typeof decision, GarageStatus[]> = {
      approve: [GarageStatus.PENDING_REVIEW, GarageStatus.SUSPENDED],
      reject: [GarageStatus.PENDING_REVIEW],
      suspend: [GarageStatus.ACTIVE],
    };
    if (!allowed[decision].includes(garage.status)) {
      throw new ConflictException(
        `Cannot ${decision} a garage that is ${garage.status.toLowerCase()}`,
      );
    }
    if (decision !== 'approve' && !note) {
      throw new BadRequestException('Tell the owner why, so they can fix it');
    }
    const status = {
      approve: GarageStatus.ACTIVE,
      reject: GarageStatus.REJECTED,
      suspend: GarageStatus.SUSPENDED,
    }[decision];
    await this.garages.update(id, {
      status,
      reviewNote: note ?? null,
      reviewedAt: new Date(),
      reviewedById: adminId,
    });
    await this.invalidate();
    const copy = {
      approve: {
        title: 'Your garage is live',
        body: `${garage.name} is now visible to drivers.`,
      },
      reject: {
        title: 'Garage needs changes',
        body: `${garage.name} was not approved: ${note}`,
      },
      suspend: {
        title: 'Garage suspended',
        body: `${garage.name} was suspended: ${note}`,
      },
    }[decision];
    await this.notifications.notify(garage.ownerId, {
      type: `garage.${decision === 'approve' ? 'approved' : decision === 'reject' ? 'rejected' : 'suspended'}`,
      ...copy,
      data: { garageId: id },
      email: true,
    });
    return this.adminGet(id);
  }

  async countByStatus() {
    const rows = await this.garages
      .createQueryBuilder('g')
      .select('g.status', 'status')
      .addSelect('count(*)::int', 'count')
      .groupBy('g.status')
      .getRawMany<{ status: GarageStatus; count: number }>();
    return Object.fromEntries(rows.map((r) => [r.status, r.count]));
  }

  ownerGarageIds(ownerId: string) {
    return this.garages
      .find({ where: { ownerId }, select: { id: true } })
      .then((rows) => rows.map((r) => r.id));
  }

  baysByIds(ids: string[]) {
    return ids.length
      ? this.bays.find({ where: { id: In(ids) }, relations: { garage: true } })
      : [];
  }

  invalidate() {
    return this.cache.bump(CACHE_GARAGES, CACHE_AVAILABILITY);
  }
}
