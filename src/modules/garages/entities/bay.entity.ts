import { Check, Column, Entity, Index, ManyToOne } from 'typeorm';

import { BaseEntity, decimalTransformer } from '../../../database/base.entity';
import { BayKind, BayStatus, ConnectorType } from '../garage.enums';
import { Garage } from './garage.entity';

/** One bookable space in a garage: parking only, or parking with a charger. */
@Entity('bays')
@Index('uq_bays_garage_label', ['garageId', 'label'], { unique: true })
@Check('ck_bays_price_positive', '"price_per_hour" > 0')
@Check(
  'ck_bays_charger_fields',
  `("kind" = 'PARKING') OR ("connector" IS NOT NULL AND "power_kw" IS NOT NULL)`,
)
export class Bay extends BaseEntity {
  @Index()
  @Column('uuid')
  garageId!: string;

  @ManyToOne(() => Garage, (g) => g.bays, { onDelete: 'CASCADE' })
  garage!: Garage;

  /** Owner-facing name painted on the floor, e.g. "B2". */
  @Column({ length: 30 })
  label!: string;

  @Column({ type: 'enum', enum: BayKind, enumName: 'bay_kind' })
  kind!: BayKind;

  @Column({
    type: 'enum',
    enum: ConnectorType,
    enumName: 'connector_type',
    nullable: true,
  })
  connector!: ConnectorType | null;

  @Column({
    type: 'decimal',
    precision: 6,
    scale: 1,
    nullable: true,
    transformer: decimalTransformer,
  })
  powerKw!: number | null;

  /** BDT per hour, charging included for charging bays. */
  @Column({
    type: 'decimal',
    precision: 10,
    scale: 2,
    transformer: decimalTransformer,
  })
  pricePerHour!: number;

  @Index()
  @Column({
    type: 'enum',
    enum: BayStatus,
    enumName: 'bay_status',
    default: BayStatus.ACTIVE,
  })
  status!: BayStatus;

  @Column({ type: 'varchar', length: 300, nullable: true })
  notes!: string | null;
}
