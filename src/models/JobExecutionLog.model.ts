import mongoose, { Document, Schema, Types } from 'mongoose';

export enum JobExecutionStatus {
  RUNNING = 'RUNNING',
  COMPLETED = 'COMPLETED',
  FAILED = 'FAILED',
}

export interface IJobExecutionLog extends Document {
  jobName: string;
  orgId?: Types.ObjectId | null;
  targetMonthKey: string;
  status: JobExecutionStatus;
  triggeredBy: 'STARTUP_CATCHUP' | 'MANUAL_ADMIN' | 'SCHEDULED';
  ownerInstanceId: string;
  startedAt: Date;
  completedAt?: Date | null;
  processedSubscriptions: number;
  createdDuesCount: number;
  skippedExistingCount: number;
  errorMessage?: string;
  createdAt: Date;
  updatedAt: Date;
}

const jobExecutionLogSchema = new Schema<IJobExecutionLog>(
  {
    jobName: {
      type: String,
      required: true,
      trim: true,
    },
    orgId: {
      type: Schema.Types.ObjectId,
      ref: 'Organization',
      default: null,
    },
    targetMonthKey: {
      type: String,
      required: true,
      match: /^\d{4}-(0[1-9]|1[0-2])$/,
    },
    status: {
      type: String,
      enum: Object.values(JobExecutionStatus),
      default: JobExecutionStatus.RUNNING,
      required: true,
    },
    triggeredBy: {
      type: String,
      enum: ['STARTUP_CATCHUP', 'MANUAL_ADMIN', 'SCHEDULED'],
      required: true,
    },
    ownerInstanceId: {
      type: String,
      required: true,
      trim: true,
    },
    startedAt: {
      type: Date,
      required: true,
    },
    completedAt: {
      type: Date,
      default: null,
    },
    processedSubscriptions: {
      type: Number,
      default: 0,
    },
    createdDuesCount: {
      type: Number,
      default: 0,
    },
    skippedExistingCount: {
      type: Number,
      default: 0,
    },
    errorMessage: {
      type: String,
      maxlength: 1000,
    },
  },
  {
    timestamps: true,
    collection: 'job_execution_logs',
  }
);

jobExecutionLogSchema.index({ orgId: 1, jobName: 1, startedAt: -1 });

export const JobExecutionLogModel = mongoose.model<IJobExecutionLog>(
  'JobExecutionLog',
  jobExecutionLogSchema
);
