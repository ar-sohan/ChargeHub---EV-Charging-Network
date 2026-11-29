export enum TicketType {
  /** Something is broken. */
  FAULT = 'FAULT',
  /** Owner wants a facility improved, e.g. a faster charger or better lighting. */
  UPGRADE = 'UPGRADE',
  /** Periodic safety inspection with a checklist. */
  INSPECTION = 'INSPECTION',
}

export enum TicketCategory {
  CHARGER = 'CHARGER',
  ELECTRICAL = 'ELECTRICAL',
  PARKING_SPACE = 'PARKING_SPACE',
  NETWORK = 'NETWORK',
  SAFETY = 'SAFETY',
  OTHER = 'OTHER',
}

export enum TicketSeverity {
  LOW = 'LOW',
  MEDIUM = 'MEDIUM',
  HIGH = 'HIGH',
  CRITICAL = 'CRITICAL',
}

export enum TicketStatus {
  OPEN = 'OPEN',
  ASSIGNED = 'ASSIGNED',
  IN_PROGRESS = 'IN_PROGRESS',
  ON_HOLD = 'ON_HOLD',
  RESOLVED = 'RESOLVED',
  CLOSED = 'CLOSED',
  CANCELLED = 'CANCELLED',
}

/** Tickets still being worked; a bay stays offline while one of these takes it down. */
export const ACTIVE_TICKET_STATUSES = [
  TicketStatus.OPEN,
  TicketStatus.ASSIGNED,
  TicketStatus.IN_PROGRESS,
  TicketStatus.ON_HOLD,
];

const S = TicketStatus;
export const TICKET_TRANSITIONS: Record<TicketStatus, TicketStatus[]> = {
  [S.OPEN]: [S.ASSIGNED, S.CANCELLED],
  [S.ASSIGNED]: [S.IN_PROGRESS, S.OPEN, S.CANCELLED],
  [S.IN_PROGRESS]: [S.ON_HOLD, S.RESOLVED],
  [S.ON_HOLD]: [S.IN_PROGRESS, S.RESOLVED],
  [S.RESOLVED]: [S.CLOSED, S.IN_PROGRESS],
  [S.CLOSED]: [],
  [S.CANCELLED]: [],
};

export enum TicketEventKind {
  CREATED = 'CREATED',
  STATUS = 'STATUS',
  ASSIGNED = 'ASSIGNED',
  NOTE = 'NOTE',
  BAY_OFFLINE = 'BAY_OFFLINE',
  BAY_ONLINE = 'BAY_ONLINE',
  BOOKING_MOVED = 'BOOKING_MOVED',
  BOOKING_CANCELLED = 'BOOKING_CANCELLED',
}

/** Severity at or above which a fault takes the bay offline by default. */
export const OFFLINE_SEVERITIES = [
  TicketSeverity.HIGH,
  TicketSeverity.CRITICAL,
];

/** Resolved tickets nobody confirmed are closed automatically after this. */
export const AUTO_CLOSE_HOURS = 72;
