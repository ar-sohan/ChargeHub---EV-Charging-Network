import {
  Column,
  Entity,
  JoinColumn,
  OneToOne,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';

import { PayoutMethod } from '../user.enums';
import { User } from './user.entity';

/** Business details for a garage owner, including where we send their earnings. */
@Entity('owner_profiles')
export class OwnerProfile {
  @PrimaryColumn('uuid')
  userId!: string;

  @OneToOne(() => User, (u) => u.ownerProfile, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user!: User;

  @Column({ type: 'varchar', length: 150, nullable: true })
  businessName!: string | null;

  @Column({
    type: 'enum',
    enum: PayoutMethod,
    enumName: 'payout_method',
    nullable: true,
  })
  payoutMethod!: PayoutMethod | null;

  @Column({ type: 'varchar', length: 60, nullable: true })
  payoutAccount!: string | null;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;
}
