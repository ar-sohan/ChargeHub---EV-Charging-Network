import { Column, Entity, Index, ManyToOne, OneToMany } from 'typeorm';

import { BaseEntity } from '../../../database/base.entity';
import { User } from '../../users/entities/user.entity';
import { ALWAYS_OPEN, GarageStatus } from '../garage.enums';
import type { Amenity, OpeningHours } from '../garage.enums';
import { Bay } from './bay.entity';

@Entity('garages')
@Index('ix_garages_geo', ['latitude', 'longitude'])
export class Garage extends BaseEntity {
  @Index()
  @Column('uuid')
  ownerId!: string;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  owner!: User;

  @Column({ length: 120 })
  name!: string;

  @Column({ type: 'text', default: '' })
  description!: string;

  @Column({ length: 200 })
  addressLine!: string;

  /** Neighbourhood, e.g. "Banani". */
  @Index()
  @Column({ length: 80 })
  area!: string;

  @Column({ length: 80, default: 'Dhaka' })
  city!: string;

  @Column({ type: 'double precision' })
  latitude!: number;

  @Column({ type: 'double precision' })
  longitude!: number;

  @Column({ length: 64, default: 'Asia/Dhaka' })
  timezone!: string;

  @Column({ type: 'varchar', length: 20, nullable: true })
  contactPhone!: string | null;

  @Column({ type: 'text', array: true, default: () => "'{}'" })
  photos!: string[];

  @Column({ type: 'text', array: true, default: () => "'{}'" })
  amenities!: Amenity[];

  @Column({ type: 'jsonb', default: () => `'${JSON.stringify(ALWAYS_OPEN)}'` })
  openingHours!: OpeningHours;

  @Index()
  @Column({
    type: 'enum',
    enum: GarageStatus,
    enumName: 'garage_status',
    default: GarageStatus.DRAFT,
  })
  status!: GarageStatus;

  /** Admin's note when rejecting or suspending, shown to the owner. */
  @Column({ type: 'varchar', length: 500, nullable: true })
  reviewNote!: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  reviewedAt!: Date | null;

  @Column({ type: 'uuid', nullable: true })
  reviewedById!: string | null;

  @OneToMany(() => Bay, (b) => b.garage)
  bays!: Bay[];
}
