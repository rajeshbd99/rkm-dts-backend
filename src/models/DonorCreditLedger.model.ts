import mongoose, { Document, Schema, Types } from 'mongoose';

export enum CreditEntryType {
  CREDIT_ADDED = 'CREDIT_ADDED',
  CREDIT_APPLIED = 'CREDIT_APPLIED',
  CREDIT_REVERSED = 'CREDIT_REVERSED',
}

export interface IDonorCreditLedger extends Document {
  orgId: Types.ObjectId;
  donorId: Types.ObjectId;
  entryType: CreditEntryType;
  amountPaisa: number;
  signedAmountPaisa: number;
  balanceAfterPaisa: number;
  paymentId?: Types.ObjectId | null;
  monthlyDueId?: Types.ObjectId | null;
  monthKey?: string | null;
  reason: string;
  idempotencyKey?: string;
  createdBy: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const donorCreditLedgerSchema = new Schema<IDonorCreditLedger>(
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
    entryType: {
      type: String,
      enum: Object.values(CreditEntryType),
      required: true,
    },
    amountPaisa: {
      type: Number,
      required: true,
      min: 1,
    },
    signedAmountPaisa: {
      type: Number,
      required: true,
    },
    balanceAfterPaisa: {
      type: Number,
      required: true,
      min: 0,
    },
    paymentId: {
      type: Schema.Types.ObjectId,
      ref: 'Payment',
      default: null,
    },
    monthlyDueId: {
      type: Schema.Types.ObjectId,
      ref: 'MonthlyDue',
      default: null,
    },
    monthKey: {
      type: String,
      default: null,
    },
    reason: {
      type: String,
      required: true,
      trim: true,
      maxlength: 300,
    },
    idempotencyKey: {
      type: String,
      trim: true,
      maxlength: 128,
    },
    createdBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
  },
  {
    timestamps: true,
    collection: 'donor_credit_ledger',
  }
);

donorCreditLedgerSchema.index({ orgId: 1, donorId: 1, createdAt: -1 });
donorCreditLedgerSchema.index({ orgId: 1, paymentId: 1 });

export const DonorCreditLedgerModel = mongoose.model<IDonorCreditLedger>(
  'DonorCreditLedger',
  donorCreditLedgerSchema
);
