import { ClientSession, Types } from 'mongoose';
import { AuditLogModel } from '../models/AuditLog.model';

export interface RecordAuditInput {
  orgId?: Types.ObjectId | string | null;
  actorUid: Types.ObjectId | string;
  actorRole: string;
  action: string;
  entityType: string;
  entityId: string;
  reason?: string;
  correlationId?: string;
  beforeSnapshot?: Record<string, unknown> | null;
  afterSnapshot?: Record<string, unknown> | null;
  session?: ClientSession;
}

export class AuditLogService {
  static async record(input: RecordAuditInput): Promise<void> {
    await AuditLogModel.create(
      [
        {
          orgId: input.orgId ? new Types.ObjectId(input.orgId) : null,
          actorUid: new Types.ObjectId(input.actorUid),
          actorRole: input.actorRole,
          action: input.action,
          entityType: input.entityType,
          entityId: input.entityId,
          timestamp: new Date(),
          reason: input.reason,
          correlationId: input.correlationId,
          beforeSnapshot: input.beforeSnapshot ?? null,
          afterSnapshot: input.afterSnapshot ?? null,
        },
      ],
      input.session ? { session: input.session } : undefined
    );
  }
}
