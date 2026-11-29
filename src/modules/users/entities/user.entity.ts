import { Column, Entity, Index, OneToOne } from 'typeorm';

import { BaseEntity } from '../../../database/base.entity';
import { UserRole, UserStatus } from '../user.enums';
import { OwnerProfile } from './owner-profile.entity';
import { TechnicianProfile } from './technician-profile.entity';

@Entity('users')
export class User extends BaseEntity {
  @Column({ length: 120 })
  fullName!: string;

  /** Always stored lower-cased; see UsersService.normaliseEmail. */
  @Index('uq_users_email', { unique: true })
  @Column({ length: 254 })
  email!: string;

  @Index('uq_users_phone', { unique: true, where: 'phone IS NOT NULL' })
  @Column({ type: 'varchar', length: 20, nullable: true })
  phone!: string | null;

  @Column({ select: false })
  passwordHash!: string;

  @Index()
  @Column({ type: 'enum', enum: UserRole, enumName: 'user_role' })
  role!: UserRole;

  @Index()
  @Column({
    type: 'enum',
    enum: UserStatus,
    enumName: 'user_status',
    default: UserStatus.ACTIVE,
  })
  status!: UserStatus;

  @Column({ type: 'varchar', length: 500, nullable: true })
  avatarUrl!: string | null;

  @Column({ type: 'varchar', length: 300, nullable: true })
  statusReason!: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  lastLoginAt!: Date | null;

  @OneToOne(() => OwnerProfile, (p) => p.user)
  ownerProfile?: OwnerProfile;

  @OneToOne(() => TechnicianProfile, (p) => p.user)
  technicianProfile?: TechnicianProfile;
}
