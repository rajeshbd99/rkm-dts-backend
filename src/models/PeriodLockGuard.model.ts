import mongoose, { Document, Schema, Types } from 'mongoose';

/**
 * Shared per-organization guard document touched by both period-lock mutations
 * and financial write transactions so concurrent period closing and backdated
 * financial writes produce a MongoDB WriteConflict and serialize cleanly.
 */
export interface IPeriodLockGuard extends Document {
  orgId: Types.ObjectId;
  guardVersion: number;
  updatedAt: Date;
}

const periodLockGuardSchema = new Schema<IPeriodLockGuard>(
  {
    orgId: {
      type: Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
      unique: true,
    },
    guardVersion: {
      type: Number,
      default: 0,
      required: true,
    },
  },
  {
    timestamps: true,
    collection: 'period_lock_guards',
  }
);

export const PeriodLockGuardModel = mongoose.model<IPeriodLockGuard>(
  'PeriodLockGuard',
  periodLockGuardSchema
);
