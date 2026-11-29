import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import * as bcrypt from 'bcrypt';
import { Brackets, DataSource, Repository } from 'typeorm';

import { paginate } from '../../common/dto/pagination.dto';
import { AuthStateService } from '../auth/auth-state.service';
import type { RegisterDto } from '../auth/dto/auth.dto';
import {
  ChangePasswordDto,
  ListUsersQueryDto,
  UpdateMeDto,
  UpdateOwnerProfileDto,
  UpdateTechnicianProfileDto,
} from './dto/users.dto';
import { OwnerProfile } from './entities/owner-profile.entity';
import {
  TechnicianProfile,
  TechnicianSkill,
} from './entities/technician-profile.entity';
import { User } from './entities/user.entity';
import { UserRole, UserStatus } from './user.enums';

export const BCRYPT_ROUNDS = 12;

/** 01XXXXXXXXX regardless of how the number was typed. */
export const normalisePhone = (phone?: string | null) =>
  phone ? phone.replace(/^\+?88/, '') : null;

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(OwnerProfile)
    private readonly owners: Repository<OwnerProfile>,
    @InjectRepository(TechnicianProfile)
    private readonly techs: Repository<TechnicianProfile>,
    @InjectDataSource() private readonly db: DataSource,
    private readonly authState: AuthStateService,
  ) {}

  hashPassword(password: string) {
    return bcrypt.hash(password, BCRYPT_ROUNDS);
  }

  /** Self sign-up, or admin-created accounts (any role, active immediately). */
  async create(
    dto: Omit<RegisterDto, 'role'> & { role: UserRole },
    opts: { byAdmin?: boolean } = {},
  ) {
    const phone = normalisePhone(dto.phone);
    const exists = await this.users.findOne({
      where: phone ? [{ email: dto.email }, { phone }] : [{ email: dto.email }],
      select: { id: true, email: true },
    });
    if (exists) {
      throw new ConflictException(
        exists.email === dto.email
          ? 'An account with this email already exists'
          : 'This phone number is already registered',
      );
    }
    if (dto.role === UserRole.TECHNICIAN && !dto.technician) {
      throw new BadRequestException(
        'Technicians must share their skills and experience',
      );
    }
    const passwordHash = await this.hashPassword(dto.password);

    return this.db.transaction(async (m) => {
      const user = await m.save(
        m.create(User, {
          fullName: dto.fullName,
          email: dto.email,
          phone,
          passwordHash,
          role: dto.role,
          status:
            dto.role === UserRole.TECHNICIAN && !opts.byAdmin
              ? UserStatus.PENDING_APPROVAL
              : UserStatus.ACTIVE,
        }),
      );
      if (dto.role === UserRole.GARAGE_OWNER) {
        await m.save(m.create(OwnerProfile, { userId: user.id, ...dto.owner }));
      }
      if (dto.role === UserRole.TECHNICIAN && dto.technician) {
        await m.save(
          m.create(TechnicianProfile, {
            userId: user.id,
            ...dto.technician,
            skills: dto.technician.skills as TechnicianSkill[],
          }),
        );
      }
      return user;
    });
  }

  findForLogin(email: string) {
    return this.users
      .createQueryBuilder('u')
      .addSelect('u.passwordHash')
      .where('u.email = :email', { email })
      .getOne();
  }

  async getById(id: string) {
    const user = await this.users.findOne({
      where: { id },
      relations: { ownerProfile: true, technicianProfile: true },
    });
    if (!user) throw new NotFoundException('User not found');
    return user;
  }

  async touchLogin(id: string) {
    await this.users.update(id, { lastLoginAt: new Date() });
  }

  async updateMe(id: string, dto: UpdateMeDto) {
    await this.users.update(id, {
      ...dto,
      ...(dto.phone !== undefined ? { phone: normalisePhone(dto.phone) } : {}),
    });
    return this.getById(id);
  }

  async changePassword(id: string, dto: ChangePasswordDto) {
    const user = await this.users
      .createQueryBuilder('u')
      .addSelect('u.passwordHash')
      .where('u.id = :id', { id })
      .getOneOrFail();
    if (!(await bcrypt.compare(dto.currentPassword, user.passwordHash))) {
      throw new UnauthorizedException('Current password is incorrect');
    }
    await this.setPassword(id, dto.newPassword);
  }

  async setPassword(id: string, password: string) {
    await this.users.update(id, {
      passwordHash: await this.hashPassword(password),
    });
  }

  async updateOwnerProfile(userId: string, dto: UpdateOwnerProfileDto) {
    await this.owners.upsert({ userId, ...dto }, ['userId']);
    return this.getById(userId);
  }

  async updateTechnicianProfile(
    userId: string,
    dto: UpdateTechnicianProfileDto,
  ) {
    await this.techs.upsert(
      { userId, ...dto, skills: dto.skills as TechnicianSkill[] | undefined },
      ['userId'],
    );
    return this.getById(userId);
  }

  // ---- admin operations ----

  async list(query: ListUsersQueryDto) {
    const qb = this.users
      .createQueryBuilder('u')
      .leftJoinAndSelect('u.technicianProfile', 'tp')
      .leftJoinAndSelect('u.ownerProfile', 'op')
      .orderBy('u.createdAt', 'DESC')
      .skip(query.skip)
      .take(query.pageSize);
    if (query.role) qb.andWhere('u.role = :role', { role: query.role });
    if (query.status)
      qb.andWhere('u.status = :status', { status: query.status });
    if (query.q) {
      const q = `%${query.q.toLowerCase()}%`;
      qb.andWhere(
        new Brackets((w) =>
          w
            .where('LOWER(u.fullName) LIKE :q', { q })
            .orWhere('u.email LIKE :q', { q })
            .orWhere('u.phone LIKE :q', { q }),
        ),
      );
    }
    const [items, total] = await qb.getManyAndCount();
    return paginate(items, total, query);
  }

  async setStatus(
    id: string,
    status: UserStatus,
    reason: string | null,
    actorId: string,
  ) {
    const user = await this.getById(id);
    if (user.id === actorId)
      throw new BadRequestException('You cannot change your own status');
    await this.db.transaction(async (m) => {
      await m.update(User, id, { status, statusReason: reason });
      if (user.role === UserRole.TECHNICIAN && status === UserStatus.ACTIVE) {
        await m.update(TechnicianProfile, id, {
          approvedAt: new Date(),
          approvedById: actorId,
        });
      }
    });
    await this.authState.evict(id);
    return this.getById(id);
  }
}
