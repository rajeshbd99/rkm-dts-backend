import mongoose, { Document, Schema, Types } from 'mongoose';

export enum MonthlyDueStatus {
  UNPAID = 'UNPAID',
  PARTIAL = 'PARTIAL',
  PAID = 'PAID',
  WAIVED = 'WAIVED',
}

export interface IMonthlyDue extends Document {
  orgId: Types.ObjectId;
  subscriptionId: Types.ObjectId;
  donorId: Types.ObjectId;
  monthKey: string; // YYYY-MM
  dueDate: Date;
  overdueStartsAt: Date;
  originalAmountPaisa: number;
  waivedAmountPaisa: number;
  netAmountPaisa: number;
  paidAmountPaisa: number;
  remainingBalancePaisa: number;
  status: MonthlyDueStatus;
  donorSnapshot: {
    donorCode: string;
    name: string;
    phone?: string | null;
  };
  subscriptionSnapshot: {
    subscriptionCode: string;
    collectorId?: Types.ObjectId | null;
  };
  generatedAt: Date;
  generatedByJobId?: Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const monthlyDueSchema = new Schema<IMonthlyDue>(
  {
    orgId: {
      type: Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
    },
    subscriptionId: {
      type: Schema.Types.ObjectId,
      ref: 'Subscription',
      required: true,
    },
    donorId: {
      type: Schema.Types.ObjectId,
      ref: 'Donor',
      required: true,
    },
    monthKey: {
      type: String,
      required: true,
      match: /^\d{4}-(0[1-9]|1[0-2])$/,
    },
    dueDate: {
      type: Date,
      required: true,
    },
    overdueStartsAt: {
      type: Date,
      required: true,
    },
    originalAmountPaisa: {
      type: Number,
      required: true,
      min: 1,
    },
    waivedAmountPaisa: {
      type: Number,
      default: 0,
      min: 0,
      required: true,
    },
    netAmountPaisa: {
      type: Number,
      required: true,
      min: 0,
    },
    paidAmountPaisa: {
      type: Number,
      default: 0,
      min: 0,
      required: true,
    },
    remainingBalancePaisa: {
      type: Number,
      required: true,
      min: 0,
    },
    status: {
      type: String,
      enum: Object.values(MonthlyDueStatus),
      default: MonthlyDueStatus.UNPAID,
      required: true,
    },
    donorSnapshot: {
      type: Schema.Types.Mixed,
      required: true,
    },
    subscriptionSnapshot: {
      type: Schema.Types.Mixed,
      required: true,
    },
    generatedAt: {
      type: Date,
      required: true,
    },
    generatedByJobId: {
      type: Schema.Types.ObjectId,
      ref: 'JobExecutionLog',
      default: null,
    },
  },
  {
    timestamps: true,
    collection: 'monthly_dues',
  }
);

monthlyDueSchema.index(
  { orgId: 1, subscriptionId: 1, monthKey: 1 },
  { unique: true }
);
monthlyDueSchema.index({ orgId: 1, donorId: 1, monthKey: 1 });
monthlyDueSchema.index({ orgId: 1, status: 1, monthKey: 1 });

export const MonthlyDueModel = mongoose.model<IMonthlyDue>(
  'MonthlyDue',
  monthlyDueSchema
);
