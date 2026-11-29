import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Request, Response } from 'express';

export interface ApiErrorBody {
  statusCode: number;
  error: string;
  message: string;
  details?: unknown;
  path: string;
  requestId?: string;
  timestamp: string;
}

/** Maps a thrown value to an HTTP status + message. Extended by later layers. */
export type ErrorMapper = (
  exception: unknown,
) => { status: number; message: string; details?: unknown } | undefined;

/**
 * Turns every error into the same JSON shape so clients only need one parser.
 * Unknown errors are logged with their stack and returned as a generic 500, so
 * internals never leak to the client.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('ExceptionFilter');

  constructor(private readonly mappers: ErrorMapper[] = []) {}

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse<Response>();
    const req = ctx.getRequest<Request & { id?: string }>();

    let status: number = HttpStatus.INTERNAL_SERVER_ERROR;
    let message = 'Something went wrong on our side. Please try again.';
    let details: unknown;

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const body = exception.getResponse();
      if (typeof body === 'string') {
        message = body;
      } else if (body && typeof body === 'object') {
        const b = body as { message?: string | string[] };
        if (Array.isArray(b.message)) {
          // class-validator returns one message per failed rule
          message = 'Validation failed';
          details = b.message;
        } else if (b.message) {
          message = b.message;
        }
      }
    } else {
      const mapped = this.mappers.map((m) => m(exception)).find(Boolean);
      if (mapped) {
        status = mapped.status;
        message = mapped.message;
        details = mapped.details;
      }
    }

    if (status >= 500) {
      this.logger.error(
        { err: exception, path: req.url, requestId: req.id },
        exception instanceof Error ? exception.message : 'Unhandled error',
      );
    }

    const payload: ApiErrorBody = {
      statusCode: status,
      error: HttpStatus[status] ?? 'ERROR',
      message,
      ...(details !== undefined ? { details } : {}),
      path: req.url,
      requestId: req.id,
      timestamp: new Date().toISOString(),
    };
    res.status(status).json(payload);
  }
}
