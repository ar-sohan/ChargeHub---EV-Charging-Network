import { Column, Entity, Index, ManyToOne } from 'typeorm';

import { BaseEntity, decimalTransformer } from '../../../database/base.entity';
import { User } from '../../users/entities/user.entity';
import { PayoutMethod } from '../../users/user.enums';
import { PayoutStatus } from '../payment.enums';

/** An owner's request to withdraw their balance; an admin sends the money. */
@Entity('payouts')
export class Payout extends BaseEntity {
  @Index()
  @Column('uuid')
  ownerId!: string;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  owner!: User;

  @Column({
    type: 'decimal',
    precision: 12,
    scale: 2,
    transformer: decimalTransformer,
  })
  amount!: number;

  @Column({ type: 'enum', enum: PayoutMethod, enumName: 'payout_method' })
  method!: PayoutMethod;

  @Column({ length: 60 })
  account!: string;

  @Index()
  @Column({
    type: 'enum',
    enum: PayoutStatus,
    enumName: 'payout_status',
    default: PayoutStatus.REQUESTED,
  })
  status!: PayoutStatus;

  /** Transfer id from bKash/Nagad/bank once paid. */
  @Column({ type: 'varchar', length: 64, nullable: true })
  reference!: string | null;

  @Column({ type: 'varchar', length: 300, nullable: true })
  note!: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  processedAt!: Date | null;

  @Column({ type: 'uuid', nullable: true })
  processedById!: string | null;
}
