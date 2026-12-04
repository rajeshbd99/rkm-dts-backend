import mongoose, { Document, Schema } from 'mongoose';

export interface IJobLock extends Document {
  lockKey: string;
  ownerInstanceId: string;
  lockedAt: Date;
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const jobLockSchema = new Schema<IJobLock>(
  {
    lockKey: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    ownerInstanceId: {
      type: String,
      required: true,
      trim: true,
    },
    lockedAt: {
      type: Date,
      required: true,
    },
    expiresAt: {
      type: Date,
      required: true,
    },
  },
  {
    timestamps: true,
    collection: 'job_locks',
  }
);

jobLockSchema.index({ expiresAt: 1 });

export const JobLockModel = mongoose.model<IJobLock>('JobLock', jobLockSchema);
