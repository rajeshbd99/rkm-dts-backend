import mongoose, { Document, Schema, Types } from 'mongoose';

export enum ReceiptStatus {
  ISSUED = 'ISSUED',
  REVERSED = 'REVERSED',
}

export interface IReceipt extends Document {
  orgId: Types.ObjectId;
  receiptNumber: string;
  receiptSeries: string;
  year: number;
  sequenceNumber: number;
  paymentId: Types.ObjectId;
  receiptType: 'OCCASIONAL' | 'MONTHLY';
  donorSnapshot: {
    donorId?: string | null;
    donorCode?: string | null;
    name: string;
    phone?: string | null;
    address?: string | null;
    isAnonymous: boolean;
  };
  organizationSnapshot: {
    organizationCode: string;
    nameBn: string;
    nameEn: string;
    address?: string | null;
    phone?: string | null;
    email?: string | null;
  };
  donationSnapshot: {
    headNameBn?: string;
    headNameEn?: string;
    campaignNameBn?: string | null;
    campaignNameEn?: string | null;
    monthsCovered?: string[];
    creditAppliedPaisa?: number;
    excessCreditPaisa?: number;
    paymentMethod: string;
    isCash: boolean;
    transactionReference?: string | null;
    transactionDate: Date;
    collectorName: string;
    notes?: string | null;
  };
  amountSnapshot: {
    amountPaisa: number;
    amountBdtString: string;
    amountWordsBn: string;
    amountWordsEn: string;
  };
  status: ReceiptStatus;
  reprintCount: number;
  lastReprintedAt?: Date | null;
  issuedAt: Date;
  issuedBy: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const receiptSchema = new Schema<IReceipt>(
  {
    orgId: {
      type: Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
    },
    receiptNumber: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
    },
    receiptSeries: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
    },
    year: {
      type: Number,
      required: true,
    },
    sequenceNumber: {
      type: Number,
      required: true,
    },
    paymentId: {
      type: Schema.Types.ObjectId,
      ref: 'Payment',
      required: true,
    },
    receiptType: {
      type: String,
      enum: ['OCCASIONAL', 'MONTHLY'],
      required: true,
    },
    donorSnapshot: {
      type: Schema.Types.Mixed,
      required: true,
    },
    organizationSnapshot: {
      type: Schema.Types.Mixed,
      required: true,
    },
    donationSnapshot: {
      type: Schema.Types.Mixed,
      required: true,
    },
    amountSnapshot: {
      type: Schema.Types.Mixed,
      required: true,
    },
    status: {
      type: String,
      enum: Object.values(ReceiptStatus),
      default: ReceiptStatus.ISSUED,
      required: true,
    },
    reprintCount: {
      type: Number,
      default: 0,
      required: true,
    },
    lastReprintedAt: {
      type: Date,
      default: null,
    },
    issuedAt: {
      type: Date,
      required: true,
    },
    issuedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
  },
  {
    timestamps: true,
    collection: 'receipts',
  }
);

receiptSchema.index({ orgId: 1, receiptNumber: 1 }, { unique: true });
receiptSchema.index({ orgId: 1, paymentId: 1 }, { unique: true });
receiptSchema.index(
  { orgId: 1, receiptSeries: 1, year: 1, sequenceNumber: 1 },
  { unique: true }
);

export const ReceiptModel = mongoose.model<IReceipt>('Receipt', receiptSchema);
