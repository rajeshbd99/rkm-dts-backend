import mongoose, { Document, Schema, Types } from 'mongoose';

export enum SubscriptionStatus {
  ACTIVE = 'ACTIVE',
  PAUSED = 'PAUSED',
  CANCELLED = 'CANCELLED',
}

export interface ISubscription extends Document {
  orgId: Types.ObjectId;
  donorId: Types.ObjectId;
  subscriptionCode: string;
  monthlyAmountPaisa: number;
  startDate: Date;
  firstEligibleMonthKey: string;
  nextEligibleMonthKey: string;
  collectorId?: Types.ObjectId | null;
  reference?: string;
  notes?: string;
  status: SubscriptionStatus;
  pausedAt?: Date | null;
  resumedAt?: Date | null;
  cancelledAt?: Date | null;
  cancellationReason?: string;
  createdBy: Types.ObjectId;
  updatedBy?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const subscriptionSchema = new Schema<ISubscription>(
  {
    orgId: {
      type: Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
    },
    donorId: {
      type: Schema.Types.ObjectId,
      ref: 'Donor',
      required: true,
    },
    subscriptionCode: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
    },
    monthlyAmountPaisa: {
      type: Number,
      required: true,
      min: 1,
    },
    startDate: {
      type: Date,
      required: true,
    },
    firstEligibleMonthKey: {
      type: String,
      required: true,
      match: /^\d{4}-(0[1-9]|1[0-2])$/,
    },
    nextEligibleMonthKey: {
      type: String,
      required: true,
      match: /^\d{4}-(0[1-9]|1[0-2])$/,
    },
    collectorId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    reference: {
      type: String,
      trim: true,
      maxlength: 120,
    },
    notes: {
      type: String,
      trim: true,
      maxlength: 1000,
    },
    status: {
      type: String,
      enum: Object.values(SubscriptionStatus),
      default: SubscriptionStatus.ACTIVE,
      required: true,
    },
    pausedAt: {
      type: Date,
      default: null,
    },
    resumedAt: {
      type: Date,
      default: null,
    },
    cancelledAt: {
      type: Date,
      default: null,
    },
    cancellationReason: {
      type: String,
      trim: true,
      maxlength: 500,
    },
    createdBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    updatedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
    },
  },
  {
    timestamps: true,
    collection: 'subscriptions',
  }
);

subscriptionSchema.index({ orgId: 1, subscriptionCode: 1 }, { unique: true });
subscriptionSchema.index({ orgId: 1, donorId: 1, status: 1 });
subscriptionSchema.index({ orgId: 1, status: 1 });

export const SubscriptionModel = mongoose.model<ISubscription>(
  'Subscription',
  subscriptionSchema
);
