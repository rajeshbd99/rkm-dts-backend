import mongoose, { Document, Schema, Types } from 'mongoose';
import { DonationType } from './Payment.model';

export interface IPaymentReversal extends Document {
  orgId: Types.ObjectId;
  paymentId: Types.ObjectId;
  receiptId?: Types.ObjectId | null;
  donorId?: Types.ObjectId | null;
  donationType: DonationType;
  reversedAmountPaisa: number;
  reversedCreditAppliedPaisa: number;
  reversedExcessCreditPaisa: number;
  reason: string;
  idempotencyKey: string;
  requestHash: string;
  reversedBy: Types.ObjectId;
  reversedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const paymentReversalSchema = new Schema<IPaymentReversal>(
  {
    orgId: {
      type: Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
    },
    paymentId: {
      type: Schema.Types.ObjectId,
      ref: 'Payment',
      required: true,
    },
    receiptId: {
      type: Schema.Types.ObjectId,
      ref: 'Receipt',
      default: null,
    },
    donorId: {
      type: Schema.Types.ObjectId,
      ref: 'Donor',
      default: null,
    },
    donationType: {
      type: String,
      enum: Object.values(DonationType),
      required: true,
    },
    reversedAmountPaisa: {
      type: Number,
      required: true,
      min: 1,
    },
    reversedCreditAppliedPaisa: {
      type: Number,
      default: 0,
      min: 0,
      required: true,
    },
    reversedExcessCreditPaisa: {
      type: Number,
      default: 0,
      min: 0,
      required: true,
    },
    reason: {
      type: String,
      required: true,
      trim: true,
      minlength: 3,
      maxlength: 500,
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
    reversedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    reversedAt: {
      type: Date,
      required: true,
    },
  },
  {
    timestamps: true,
    collection: 'payment_reversals',
  }
);

paymentReversalSchema.index({ orgId: 1, paymentId: 1 }, { unique: true });
paymentReversalSchema.index({ orgId: 1, idempotencyKey: 1 }, { unique: true });
paymentReversalSchema.index({ orgId: 1, reversedAt: -1 });

export const PaymentReversalModel = mongoose.model<IPaymentReversal>(
  'PaymentReversal',
  paymentReversalSchema
);
