import mongoose, { Document, Schema, Types } from 'mongoose';

export interface IWaiver extends Document {
  orgId: Types.ObjectId;
  monthlyDueId: Types.ObjectId;
  subscriptionId: Types.ObjectId;
  donorId: Types.ObjectId;
  monthKey: string;
  originalAmountPaisa: number;
  previouslyWaivedPaisa: number;
  waivedAmountPaisa: number;
  remainingBalanceBeforePaisa: number;
  remainingBalanceAfterPaisa: number;
  reason: string;
  approvedBy: Types.ObjectId;
  approvedAt: Date;
  idempotencyKey: string;
  requestHash: string;
  createdAt: Date;
  updatedAt: Date;
}

const waiverSchema = new Schema<IWaiver>(
  {
    orgId: {
      type: Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
    },
    monthlyDueId: {
      type: Schema.Types.ObjectId,
      ref: 'MonthlyDue',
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
    originalAmountPaisa: {
      type: Number,
      required: true,
      min: 1,
    },
    previouslyWaivedPaisa: {
      type: Number,
      required: true,
      min: 0,
    },
    waivedAmountPaisa: {
      type: Number,
      required: true,
      min: 1,
    },
    remainingBalanceBeforePaisa: {
      type: Number,
      required: true,
      min: 0,
    },
    remainingBalanceAfterPaisa: {
      type: Number,
      required: true,
      min: 0,
    },
    reason: {
      type: String,
      required: true,
      trim: true,
      minlength: 3,
      maxlength: 500,
    },
    approvedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    approvedAt: {
      type: Date,
      required: true,
    },
    idempotencyKey: {
      type: String,
      required: true,
      trim: true,
      maxlength: 128,
    },
    requestHash: {
      type: String,
      required: true,
      trim: true,
      maxlength: 128,
    },
  },
  {
    timestamps: true,
    collection: 'waivers',
  }
);

waiverSchema.index({ orgId: 1, idempotencyKey: 1 }, { unique: true });
waiverSchema.index({ orgId: 1, monthlyDueId: 1, createdAt: -1 });
waiverSchema.index({ orgId: 1, donorId: 1, createdAt: -1 });

export const WaiverModel = mongoose.model<IWaiver>('Waiver', waiverSchema);
