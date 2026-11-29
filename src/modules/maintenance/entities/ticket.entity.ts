import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
} from 'typeorm';

import { BaseEntity, decimalTransformer } from '../../../database/base.entity';
import { Bay } from '../../garages/entities/bay.entity';
import { Garage } from '../../garages/entities/garage.entity';
import { User } from '../../users/entities/user.entity';
import { UserRole } from '../../users/user.enums';
import {
  TicketCategory,
  TicketEventKind,
  TicketSeverity,
  TicketStatus,
  TicketType,
} from '../maintenance.enums';

export interface PartUsed {
  name: string;
  quantity: number;
  unitCost?: number;
}

export interface ChecklistItem {
  item: string;
  ok: boolean;
  note?: string;
}

@Entity('maintenance_tickets')
@Index('ix_tickets_garage_status', ['garageId', 'status'])
@Index('ix_tickets_technician_status', ['technicianId', 'status'])
export class MaintenanceTicket extends BaseEntity {
  @Index('uq_tickets_reference', { unique: true })
  @Column({ length: 12 })
  reference!: string;

  @Column('uuid')
  garageId!: string;

  @ManyToOne(() => Garage, { onDelete: 'CASCADE' })
  garage!: Garage;

  @Column({ type: 'uuid', nullable: true })
  bayId!: string | null;

  @ManyToOne(() => Bay, { onDelete: 'SET NULL', nullable: true })
  bay!: Bay | null;

  @Column({ type: 'enum', enum: TicketType, enumName: 'ticket_type' })
  type!: TicketType;

  @Column({ type: 'enum', enum: TicketCategory, enumName: 'ticket_category' })
  category!: TicketCategory;

  @Column({ type: 'enum', enum: TicketSeverity, enumName: 'ticket_severity' })
  severity!: TicketSeverity;

  @Column({ length: 140 })
  title!: string;

  @Column({ type: 'text' })
  description!: string;

  @Column({ type: 'text', array: true, default: () => "'{}'" })
  photos!: string[];

  @Index()
  @Column({
    type: 'enum',
    enum: TicketStatus,
    enumName: 'ticket_status',
    default: TicketStatus.OPEN,
  })
  status!: TicketStatus;

  @Column('uuid')
  reportedById!: string;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  reportedBy!: User;

  @Column({ type: 'enum', enum: UserRole, enumName: 'user_role' })
  reporterRole!: UserRole;

  @Column({ type: 'uuid', nullable: true })
  technicianId!: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  technician!: User | null;

  /** True while this ticket keeps its bay OUT_OF_SERVICE. */
  @Column({ default: false })
  takesBayOffline!: boolean;

  /** Bookings starting before this are moved or cancelled when the bay goes offline. */
  @Column({ type: 'timestamptz', nullable: true })
  expectedBackAt!: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  assignedAt!: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  startedAt!: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  resolvedAt!: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  closedAt!: Date | null;

  @Column({ type: 'text', nullable: true })
  resolutionNote!: string | null;

  @Column({ type: 'jsonb', default: () => "'[]'" })
  partsUsed!: PartUsed[];

  @Column({
    type: 'decimal',
    precision: 5,
    scale: 1,
    nullable: true,
    transformer: decimalTransformer,
  })
  laborHours!: number | null;

  @Column({ type: 'jsonb', nullable: true })
  checklist!: ChecklistItem[] | null;

  @OneToMany(() => TicketEvent, (e) => e.ticket)
  events!: TicketEvent[];
}

/** Timeline of everything that happened to a ticket. */
@Entity('maintenance_ticket_events')
export class TicketEvent {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Index()
  @Column('uuid')
  ticketId!: string;

  @ManyToOne(() => MaintenanceTicket, (t) => t.events, { onDelete: 'CASCADE' })
  ticket!: MaintenanceTicket;

  @Column({ type: 'uuid', nullable: true })
  actorId!: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  actor!: User | null;

  @Column({
    type: 'enum',
    enum: TicketEventKind,
    enumName: 'ticket_event_kind',
  })
  kind!: TicketEventKind;

  @Column({
    type: 'enum',
    enum: TicketStatus,
    enumName: 'ticket_status',
    nullable: true,
  })
  toStatus!: TicketStatus | null;

  @Column({ type: 'text', nullable: true })
  note!: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;
}
