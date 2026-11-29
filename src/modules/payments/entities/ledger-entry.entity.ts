import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';

import { decimalTransformer } from '../../../database/base.entity';
import { User } from '../../users/entities/user.entity';
import { LedgerEntryType } from '../payment.enums';

/**
 * Append-only record of money owed to garage owners. An owner's balance is the
 * sum of their entries; nothing is ever updated in place, so balances can be
 * audited and rebuilt.
 */
@Entity('ledger_entries')
@Index('ix_ledger_owner_created', ['ownerId', 'createdAt'])
// A booking settles at most once.
@Index('uq_ledger_booking_earning', ['bookingId', 'type'], {
  unique: true,
  where: `booking_id IS NOT NULL AND type = 'EARNING'`,
})
export class LedgerEntry {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column('uuid')
  ownerId!: string;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  owner!: User;

  @Column({
    type: 'enum',
    enum: LedgerEntryType,
    enumName: 'ledger_entry_type',
  })
  type!: LedgerEntryType;

  /** Positive credits the owner, negative debits. */
  @Column({
    type: 'decimal',
    precision: 12,
    scale: 2,
    transformer: decimalTransformer,
  })
  amount!: number;

  @Column({ type: 'uuid', nullable: true })
  bookingId!: string | null;

  @Column({ type: 'uuid', nullable: true })
  payoutId!: string | null;

  @Column({ type: 'varchar', length: 200 })
  description!: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;
}
