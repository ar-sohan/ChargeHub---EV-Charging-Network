export const ACCESS_COOKIE = 'ch_at';
export const REFRESH_COOKIE = 'ch_rt';
export const JWT_ISSUER = 'chargehub-api';
export const JWT_AUDIENCE = 'chargehub-web';
export const SOCKET_AUDIENCE = 'chargehub-socket';

/** Domain events emitted by auth; consumers (mail, audit) subscribe to them. */
export const AuthEvents = {
  Registered: 'auth.registered',
  PasswordResetRequested: 'auth.password_reset_requested',
  PasswordChanged: 'auth.password_changed',
} as const;

export interface PasswordResetRequestedEvent {
  userId: string;
  email: string;
  fullName: string;
  resetUrl: string;
}

export interface RegisteredEvent {
  userId: string;
  email: string;
  fullName: string;
  role: string;
}
