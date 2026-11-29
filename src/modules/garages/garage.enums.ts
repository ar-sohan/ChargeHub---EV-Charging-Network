export enum GarageStatus {
  DRAFT = 'DRAFT',
  PENDING_REVIEW = 'PENDING_REVIEW',
  ACTIVE = 'ACTIVE',
  REJECTED = 'REJECTED',
  SUSPENDED = 'SUSPENDED',
}

export enum BayKind {
  /** Parking only. */
  PARKING = 'PARKING',
  /** Parking space with a charger. */
  CHARGING = 'CHARGING',
}

export enum ConnectorType {
  TYPE2 = 'TYPE2',
  CCS2 = 'CCS2',
  CHADEMO = 'CHADEMO',
  GBT = 'GBT',
  TYPE1 = 'TYPE1',
  /** Regular three-pin socket, common for e-bikes and easy-bikes. */
  SOCKET_3PIN = 'SOCKET_3PIN',
}

export enum BayStatus {
  ACTIVE = 'ACTIVE',
  /** Set automatically while a maintenance ticket is open on the bay. */
  OUT_OF_SERVICE = 'OUT_OF_SERVICE',
  /** Owner switched it off. */
  DISABLED = 'DISABLED',
}

export const AMENITIES = [
  'COVERED',
  'CCTV',
  'SECURITY_GUARD',
  'RESTROOM',
  'WAITING_AREA',
  'WIFI',
  'CAFE_NEARBY',
  'WHEELCHAIR_ACCESS',
] as const;
export type Amenity = (typeof AMENITIES)[number];

export const WEEKDAYS = [
  'mon',
  'tue',
  'wed',
  'thu',
  'fri',
  'sat',
  'sun',
] as const;
export type Weekday = (typeof WEEKDAYS)[number];

/** "HH:mm" local time; close may be "24:00". null = closed that day. */
export type DayHours = { open: string; close: string } | null;
export type OpeningHours = Record<Weekday, DayHours>;

export const ALWAYS_OPEN: OpeningHours = Object.fromEntries(
  WEEKDAYS.map((d) => [d, { open: '00:00', close: '24:00' }]),
) as OpeningHours;
