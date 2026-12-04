import mongoose, { Document, Schema, Types } from 'mongoose';

export interface IAuditLog extends Document {
  orgId?: Types.ObjectId | null;
  actorUid: Types.ObjectId;
  actorRole: string;
  action: string;
  entityType: string;
  entityId: string;
  timestamp: Date;
  reason?: string;
  correlationId?: string;
  beforeSnapshot?: Record<string, unknown> | null;
  afterSnapshot?: Record<string, unknown> | null;
}

const auditLogSchema = new Schema<IAuditLog>(
  {
    orgId: {
      type: Schema.Types.ObjectId,
      ref: 'Organization',
      default: null,
    },
    actorUid: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    actorRole: {
      type: String,
      required: true,
    },
    action: {
      type: String,
      required: true,
      trim: true,
    },
    entityType: {
      type: String,
      required: true,
      trim: true,
    },
    entityId: {
      type: String,
      required: true,
      trim: true,
    },
    timestamp: {
      type: Date,
      default: Date.now,
      required: true,
    },
    reason: {
      type: String,
      trim: true,
      maxlength: 500,
    },
    correlationId: {
      type: String,
      trim: true,
    },
    beforeSnapshot: {
      type: Schema.Types.Mixed,
      default: null,
    },
    afterSnapshot: {
      type: Schema.Types.Mixed,
      default: null,
    },
  },
  {
    timestamps: false,
    collection: 'audit_logs',
  }
);

auditLogSchema.index({ orgId: 1, timestamp: -1 });
auditLogSchema.index({ actorUid: 1, timestamp: -1 });
auditLogSchema.index({ entityType: 1, entityId: 1, timestamp: -1 });

export const AuditLogModel = mongoose.model<IAuditLog>('AuditLog', auditLogSchema);
