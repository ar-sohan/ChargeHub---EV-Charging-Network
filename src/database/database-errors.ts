import { HttpStatus } from '@nestjs/common';
import { EntityNotFoundError, QueryFailedError } from 'typeorm';

import type { ErrorMapper } from '../common/filters/all-exceptions.filter';

/** Postgres SQLSTATE codes we translate into client errors. */
export const PG = {
  UNIQUE_VIOLATION: '23505',
  FOREIGN_KEY_VIOLATION: '23503',
  EXCLUSION_VIOLATION: '23P01',
  CHECK_VIOLATION: '23514',
  INVALID_TEXT: '22P02',
} as const;

export const pgCode = (e: unknown): string | undefined =>
  e instanceof QueryFailedError
    ? (e.driverError as { code?: string })?.code
    : undefined;

export const databaseErrorMapper: ErrorMapper = (e) => {
  if (e instanceof EntityNotFoundError) {
    return { status: HttpStatus.NOT_FOUND, message: 'Resource not found' };
  }
  switch (pgCode(e)) {
    case PG.UNIQUE_VIOLATION:
      return {
        status: HttpStatus.CONFLICT,
        message: 'A record with these details already exists',
      };
    case PG.EXCLUSION_VIOLATION:
      return {
        status: HttpStatus.CONFLICT,
        message: 'That time slot was just taken',
      };
    case PG.FOREIGN_KEY_VIOLATION:
      return {
        status: HttpStatus.CONFLICT,
        message: 'Referenced record is missing or still in use',
      };
    case PG.CHECK_VIOLATION:
      return {
        status: HttpStatus.BAD_REQUEST,
        message: 'Value violates a data rule',
      };
    case PG.INVALID_TEXT:
      return {
        status: HttpStatus.BAD_REQUEST,
        message: 'Malformed identifier',
      };
  }
  return undefined;
};
