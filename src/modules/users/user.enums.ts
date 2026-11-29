export enum UserRole {
  DRIVER = 'DRIVER',
  GARAGE_OWNER = 'GARAGE_OWNER',
  TECHNICIAN = 'TECHNICIAN',
  ADMIN = 'ADMIN',
}

export enum UserStatus {
  ACTIVE = 'ACTIVE',
  /** Technicians wait for an admin to verify their credentials. */
  PENDING_APPROVAL = 'PENDING_APPROVAL',
  SUSPENDED = 'SUSPENDED',
}

export enum PayoutMethod {
  BKASH = 'BKASH',
  NAGAD = 'NAGAD',
  BANK = 'BANK',
}

/** Roles a person may pick when signing up. Admins are only created by admins. */
export const SELF_SERVICE_ROLES = [
  UserRole.DRIVER,
  UserRole.GARAGE_OWNER,
  UserRole.TECHNICIAN,
];
