import mongoose, { Document, Schema, Types } from 'mongoose';

export enum PeriodLockStatus {
  OPEN = 'OPEN',
  CLOSED = 'CLOSED',
}

export interface IPeriodLock extends Document {
  orgId: Types.ObjectId;
  periodStart: Date;
  periodEnd: Date;
  status: PeriodLockStatus;
  closedBy?: Types.ObjectId;
  closedAt?: Date;
  reopenedBy?: Types.ObjectId;
  reopenedAt?: Date;
  reason?: string;
  createdAt: Date;
  updatedAt: Date;
}

const periodLockSchema = new Schema<IPeriodLock>(
  {
    orgId: {
      type: Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
    },
    periodStart: {
      type: Date,
      required: true,
    },
    periodEnd: {
      type: Date,
      required: true,
    },
    status: {
      type: String,
      enum: Object.values(PeriodLockStatus),
      default: PeriodLockStatus.CLOSED,
      required: true,
    },
    closedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    closedAt: { type: Date },
    reopenedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    reopenedAt: { type: Date },
    reason: { type: String, trim: true, maxlength: 500 },
  },
  {
    timestamps: true,
    collection: 'period_locks',
  }
);

periodLockSchema.index({ orgId: 1, status: 1, periodStart: 1, periodEnd: 1 });

export const PeriodLockModel = mongoose.model<IPeriodLock>(
  'PeriodLock',
  periodLockSchema
);
