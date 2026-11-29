import {
  Column,
  Entity,
  JoinColumn,
  OneToOne,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';

import { User } from './user.entity';

export const TECHNICIAN_SKILLS = [
  'AC_CHARGERS',
  'DC_FAST_CHARGERS',
  'ELECTRICAL',
  'NETWORKING',
  'CIVIL',
  'SAFETY_INSPECTION',
] as const;
export type TechnicianSkill = (typeof TECHNICIAN_SKILLS)[number];

@Entity('technician_profiles')
export class TechnicianProfile {
  @PrimaryColumn('uuid')
  userId!: string;

  @OneToOne(() => User, (u) => u.technicianProfile, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user!: User;

  @Column({ type: 'text', array: true, default: () => "'{}'" })
  skills!: TechnicianSkill[];

  @Column({ type: 'smallint', default: 0 })
  experienceYears!: number;

  @Column({ type: 'varchar', length: 200, nullable: true })
  certification!: string | null;

  /** Free text such as "Dhaka North"; used to suggest nearby jobs. */
  @Column({ type: 'varchar', length: 120, nullable: true })
  serviceArea!: string | null;

  @Column({ type: 'text', nullable: true })
  bio!: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  approvedAt!: Date | null;

  @Column({ type: 'uuid', nullable: true })
  approvedById!: string | null;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;
}
