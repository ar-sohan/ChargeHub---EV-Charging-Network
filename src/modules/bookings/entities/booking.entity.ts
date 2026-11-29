import { Check, Column, Entity, Exclusion, Index, ManyToOne } from 'typeorm';

import { BaseEntity, decimalTransformer } from '../../../database/base.entity';
import { Bay } from '../../garages/entities/bay.entity';
import { Garage } from '../../garages/entities/garage.entity';
import { User } from '../../users/entities/user.entity';
import { BookingStatus, CancelledBy, HOLDING_SQL } from '../booking.enums';

/**
 * A driver's reservation of one bay for a time window.
 *
 * Double booking is impossible at the database level: the exclusion
 * constraint rejects two holding bookings on the same bay whose
 * [starts_at, ends_at) ranges overlap, whatever the application does.
 */
@Entity('bookings')
@Exclusion(
  'ex_bookings_no_overlap',
  `USING gist ("bay_id" WITH =, tstzrange("starts_at", "ends_at", '[)') WITH &&) WHERE ("status" IN ${HOLDING_SQL})`,
)
@Check('ck_bookings_window', '"ends_at" > "starts_at"')
@Index('ix_bookings_bay_window', ['bayId', 'startsAt'])
@Index('ix_bookings_driver_created', ['driverId', 'createdAt'])
@Index('ix_bookings_garage_starts', ['garageId', 'startsAt'])
export class Booking extends BaseEntity {
  /** Human-friendly code shown on receipts and at the gate, e.g. CH-7K2M9Q. */
  @Index('uq_bookings_reference', { unique: true })
  @Column({ length: 12 })
  reference!: string;

  @Column('uuid')
  driverId!: string;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  driver!: User;

  @Column('uuid')
  bayId!: string;

  @ManyToOne(() => Bay, { onDelete: 'RESTRICT' })
  bay!: Bay;

  @Column('uuid')
  garageId!: string;

  @ManyToOne(() => Garage, { onDelete: 'RESTRICT' })
  garage!: Garage;

  @Column({ type: 'timestamptz' })
  startsAt!: Date;

  @Column({ type: 'timestamptz' })
  endsAt!: Date;

  @Index()
  @Column({
    type: 'enum',
    enum: BookingStatus,
    enumName: 'booking_status',
    default: BookingStatus.PENDING_PAYMENT,
  })
  status!: BookingStatus;

  @Column({ type: 'timestamptz', nullable: true })
  holdExpiresAt!: Date | null;

  /** Full Bangladeshi plates run to ~22 characters, e.g. DHAKA METRO GA 11-2345. */
  @Column({ type: 'varchar', length: 32, nullable: true })
  vehiclePlate!: string | null;

  @Column({ type: 'varchar', length: 60, nullable: true })
  vehicleModel!: string | null;

  // ---- price snapshot (bay prices can change later) ----

  @Column({
    type: 'decimal',
    precision: 10,
    scale: 2,
    transformer: decimalTransformer,
  })
  hourlyRate!: number;

  @Column({ type: 'int' })
  durationMinutes!: number;

  @Column({
    type: 'decimal',
    precision: 10,
    scale: 2,
    transformer: decimalTransformer,
  })
  amount!: number;

  @Column({
    type: 'decimal',
    precision: 10,
    scale: 2,
    transformer: decimalTransformer,
  })
  platformFee!: number;

  @Column({
    type: 'decimal',
    precision: 10,
    scale: 2,
    transformer: decimalTransformer,
  })
  ownerEarning!: number;

  @Column({ length: 3, default: 'BDT' })
  currency!: string;

  // ---- session ----

  @Column({ type: 'timestamptz', nullable: true })
  checkedInAt!: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  checkedOutAt!: Date | null;

  /** Energy delivered, read off the charger at check-out. */
  @Column({
    type: 'decimal',
    precision: 8,
    scale: 2,
    nullable: true,
    transformer: decimalTransformer,
  })
  energyKwh!: number | null;

  @Column({ type: 'int', default: 0 })
  overstayMinutes!: number;

  // ---- cancellation ----

  @Column({ type: 'timestamptz', nullable: true })
  cancelledAt!: Date | null;

  @Column({
    type: 'enum',
    enum: CancelledBy,
    enumName: 'cancelled_by',
    nullable: true,
  })
  cancelledBy!: CancelledBy | null;

  @Column({ type: 'varchar', length: 300, nullable: true })
  cancellationReason!: string | null;
}
