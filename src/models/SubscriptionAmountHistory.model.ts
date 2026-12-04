import mongoose, { Document, Schema, Types } from 'mongoose';

export interface ISubscriptionAmountHistory extends Document {
  orgId: Types.ObjectId;
  subscriptionId: Types.ObjectId;
  previousAmountPaisa?: number | null;
  newAmountPaisa: number;
  effectiveFromMonthKey: string;
  reason?: string;
  changedBy: Types.ObjectId;
  changedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const subscriptionAmountHistorySchema = new Schema<ISubscriptionAmountHistory>(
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
    previousAmountPaisa: {
      type: Number,
      default: null,
    },
    newAmountPaisa: {
      type: Number,
      required: true,
      min: 1,
    },
    effectiveFromMonthKey: {
      type: String,
      required: true,
      match: /^\d{4}-(0[1-9]|1[0-2])$/,
    },
    reason: {
      type: String,
      trim: true,
      maxlength: 500,
    },
    changedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    changedAt: {
      type: Date,
      required: true,
    },
  },
  {
    timestamps: true,
    collection: 'subscription_amount_history',
  }
);

subscriptionAmountHistorySchema.index({
  orgId: 1,
  subscriptionId: 1,
  effectiveFromMonthKey: 1,
});

export const SubscriptionAmountHistoryModel =
  mongoose.model<ISubscriptionAmountHistory>(
    'SubscriptionAmountHistory',
    subscriptionAmountHistorySchema
  );
