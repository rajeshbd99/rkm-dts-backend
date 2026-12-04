import mongoose, { Document, Schema, Types } from 'mongoose';

export enum PaymentMethod {
  CASH = 'CASH',
  BANK_TRANSFER = 'BANK_TRANSFER',
  BKASH = 'BKASH',
  NAGAD = 'NAGAD',
  ROCKET = 'ROCKET',
  OTHER = 'OTHER',
}

export enum DonationType {
  OCCASIONAL = 'OCCASIONAL',
  MONTHLY = 'MONTHLY',
}

export enum PaymentStatus {
  FINALIZED = 'FINALIZED',
  REVERSED = 'REVERSED',
}

export interface IPayment extends Document {
  orgId: Types.ObjectId;
  donorId?: Types.ObjectId | null;
  isAnonymous: boolean;
  walkInDonorName?: string;
  donationType: DonationType;
  donationHeadId?: Types.ObjectId | null;
  campaignId?: Types.ObjectId | null;
  transactionDate: Date;
  amountPaisa: number;
  creditAppliedPaisa: number;
  excessCreditPaisa: number;
  paymentMethod: PaymentMethod;
  isCash: boolean;
  transactionReference?: string;
  collectorId: Types.ObjectId;
  status: PaymentStatus;
  receiptId?: Types.ObjectId;
  settlementId?: Types.ObjectId | null;
  idempotencyKey: string;
  requestHash?: string;
  notes?: string;
  createdBy: Types.ObjectId;
  finalizedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const paymentSchema = new Schema<IPayment>(
  {
    orgId: {
      type: Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
    },
    donorId: {
      type: Schema.Types.ObjectId,
      ref: 'Donor',
      default: null,
    },
    isAnonymous: {
      type: Boolean,
      default: false,
      required: true,
    },
    walkInDonorName: {
      type: String,
      trim: true,
      maxlength: 160,
    },
    donationType: {
      type: String,
      enum: Object.values(DonationType),
      required: true,
    },
    donationHeadId: {
      type: Schema.Types.ObjectId,
      ref: 'DonationHead',
      default: null,
    },
    campaignId: {
      type: Schema.Types.ObjectId,
      ref: 'Campaign',
      default: null,
    },
    transactionDate: {
      type: Date,
      required: true,
    },
    amountPaisa: {
      type: Number,
      required: true,
      min: 1,
    },
    creditAppliedPaisa: {
      type: Number,
      default: 0,
      min: 0,
      required: true,
    },
    excessCreditPaisa: {
      type: Number,
      default: 0,
      min: 0,
      required: true,
    },
    paymentMethod: {
      type: String,
      enum: Object.values(PaymentMethod),
      required: true,
    },
    isCash: {
      type: Boolean,
      required: true,
    },
    transactionReference: {
      type: String,
      trim: true,
      maxlength: 120,
    },
    collectorId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    status: {
      type: String,
      enum: Object.values(PaymentStatus),
      default: PaymentStatus.FINALIZED,
      required: true,
    },
    receiptId: {
      type: Schema.Types.ObjectId,
      ref: 'Receipt',
    },
    settlementId: {
      type: Schema.Types.ObjectId,
      ref: 'Settlement',
      default: null,
    },
    idempotencyKey: {
      type: String,
      required: true,
      trim: true,
      maxlength: 128,
    },
    requestHash: {
      type: String,
      trim: true,
      maxlength: 128,
    },
    notes: {
      type: String,
      trim: true,
      maxlength: 1000,
    },
    createdBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    finalizedAt: {
      type: Date,
      required: true,
    },
  },
  {
    timestamps: true,
    collection: 'payments',
  }
);

paymentSchema.index({ orgId: 1, idempotencyKey: 1 }, { unique: true });
paymentSchema.index({ orgId: 1, transactionDate: -1 });
paymentSchema.index({ orgId: 1, donorId: 1, transactionDate: -1 });
paymentSchema.index({ orgId: 1, collectorId: 1, transactionDate: -1 });
paymentSchema.index({ orgId: 1, donationHeadId: 1, campaignId: 1 });

export const PaymentModel = mongoose.model<IPayment>('Payment', paymentSchema);
