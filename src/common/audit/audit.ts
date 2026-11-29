import {
  CallHandler,
  ExecutionContext,
  Injectable,
  Logger,
  NestInterceptor,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { InjectRepository } from '@nestjs/typeorm';
import type { Request } from 'express';
import { Observable, tap } from 'rxjs';
import { Repository } from 'typeorm';

import { AuditLog } from '../../modules/admin/entities/audit-log.entity';

export const AUDIT = 'audit:action';
const SECRET_KEYS = /password|token|secret|cvc|number/i;

/**
 * Mark a route as an audited action. After the handler succeeds, the action,
 * target id (route param `id` by default) and the request body (secrets
 * stripped) are written to audit_logs.
 */
export const Audit = (action: string, entityType: string, idParam = 'id') =>
  SetMetadata(AUDIT, { action, entityType, idParam });

function redact(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redact);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [
        k,
        SECRET_KEYS.test(k) ? '[redacted]' : redact(v),
      ]),
    );
  }
  return value;
}

@Injectable()
export class AuditInterceptor implements NestInterceptor {
  private readonly logger = new Logger('Audit');

  constructor(
    private readonly reflector: Reflector,
    @InjectRepository(AuditLog) private readonly logs: Repository<AuditLog>,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const meta = this.reflector.get<{
      action: string;
      entityType: string;
      idParam: string;
    }>(AUDIT, context.getHandler());
    if (!meta) return next.handle();
    const req = context
      .switchToHttp()
      .getRequest<
        Request & { user?: { id: string; role: string }; id?: string }
      >();
    return next.handle().pipe(
      tap((result) => {
        const entityId =
          (req.params?.[meta.idParam] as string | undefined) ??
          (result as { id?: string } | undefined)?.id ??
          null;
        this.logs
          .save(
            this.logs.create({
              actorId: req.user?.id ?? null,
              actorRole: req.user?.role ?? null,
              action: meta.action,
              entityType: meta.entityType,
              entityId,
              metadata: redact(req.body ?? {}) as Record<string, unknown>,
              ip: req.ip?.slice(0, 64) ?? null,
              requestId: req.id ? String(req.id).slice(0, 64) : null,
            }),
          )
          .catch((err: Error) =>
            this.logger.error(`audit write failed: ${err.message}`),
          );
      }),
    );
  }
}
