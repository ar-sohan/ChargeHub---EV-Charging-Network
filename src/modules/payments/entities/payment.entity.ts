import { Column, Entity, Index, ManyToOne } from 'typeorm';

import { BaseEntity, decimalTransformer } from '../../../database/base.entity';
import { Booking } from '../../bookings/entities/booking.entity';
import { User } from '../../users/entities/user.entity';
import {
  LIVE_PAYMENT_SQL,
  PaymentMethod,
  PaymentStatus,
} from '../payment.enums';

@Entity('payments')
@Index('uq_payments_live_per_booking', ['bookingId'], {
  unique: true,
  where: `status IN ${LIVE_PAYMENT_SQL}`,
})
// The same wallet transaction can never pay for two bookings.
@Index('uq_payments_wallet_txn', ['method', 'walletTxnId'], {
  unique: true,
  where: 'wallet_txn_id IS NOT NULL',
})
@Index('uq_payments_idempotency', ['driverId', 'idempotencyKey'], {
  unique: true,
  where: 'idempotency_key IS NOT NULL',
})
export class Payment extends BaseEntity {
  @Index('uq_payments_reference', { unique: true })
  @Column({ length: 16 })
  reference!: string;

  @Index()
  @Column('uuid')
  bookingId!: string;

  @ManyToOne(() => Booking, { onDelete: 'RESTRICT' })
  booking!: Booking;

  @Index()
  @Column('uuid')
  driverId!: string;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  driver!: User;

  @Column({
    type: 'decimal',
    precision: 10,
    scale: 2,
    transformer: decimalTransformer,
  })
  amount!: number;

  @Column({ length: 3, default: 'BDT' })
  currency!: string;

  @Column({ type: 'enum', enum: PaymentMethod, enumName: 'payment_method' })
  method!: PaymentMethod;

  @Index()
  @Column({ type: 'enum', enum: PaymentStatus, enumName: 'payment_status' })
  status!: PaymentStatus;

  // ---- gateway ----
  @Index()
  @Column({ type: 'varchar', length: 64, nullable: true })
  gatewaySessionId!: string | null;

  @Column({ type: 'varchar', length: 64, nullable: true })
  gatewayTxnId!: string | null;

  /** e.g. "VISA •••• 4242" */
  @Column({ type: 'varchar', length: 40, nullable: true })
  instrument!: string | null;

  // ---- manual wallet ----
  @Column({ type: 'varchar', length: 40, nullable: true })
  walletTxnId!: string | null;

  /** The sender's wallet number, to match against the merchant statement. */
  @Column({ type: 'varchar', length: 20, nullable: true })
  payerAccount!: string | null;

  @Column({ type: 'varchar', length: 300, nullable: true })
  failureReason!: string | null;

  // ---- admin validation ----
  @Column({ type: 'timestamptz', nullable: true })
  verifiedAt!: Date | null;

  @Column({ type: 'uuid', nullable: true })
  verifiedById!: string | null;

  @Column({ type: 'varchar', length: 300, nullable: true })
  rejectionReason!: string | null;

  // ---- refunds ----
  @Column({
    type: 'decimal',
    precision: 10,
    scale: 2,
    default: 0,
    transformer: decimalTransformer,
  })
  refundDueAmount!: number;

  @Column({
    type: 'decimal',
    precision: 10,
    scale: 2,
    default: 0,
    transformer: decimalTransformer,
  })
  refundedAmount!: number;

  @Column({ type: 'timestamptz', nullable: true })
  refundedAt!: Date | null;

  @Column({ type: 'varchar', length: 64, nullable: true })
  refundReference!: string | null;

  @Column({ type: 'varchar', length: 64, nullable: true })
  idempotencyKey!: string | null;
}
